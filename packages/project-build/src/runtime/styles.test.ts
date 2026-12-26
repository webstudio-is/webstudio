import { enableMapSet } from "immer";
import { describe, expect, test } from "vitest";
import {
  buildReducedMotionIndex,
  type Breakpoint,
  getInstanceReducedMotionStates,
  getStyleDeclKey,
  getTagStyleId,
  ROOT_INSTANCE_ID,
  type Instance,
  type Prop,
  type StyleDecl,
  type StyleSource,
  type StyleSources,
  type StyleSourceSelection,
  type StyleSourceSelections,
  type Styles,
} from "@webstudio-is/sdk";
import { splitAnimationStyleValueLayers } from "@webstudio-is/css-data";
import {
  createRegularStyleSheet,
  hasActiveAnimationValue,
  toValue,
  type StyleProperty,
  type StyleValue,
} from "@webstudio-is/css-engine";
import {
  collectCssVariableReferences,
  createCssVariableDeletePayload,
  createCssVariableNamesRegex,
  createCssVariableReferenceRewritePayload,
  createCssVariableRootDefinePayload,
  createDesignTokenCreatePayload,
  createDesignTokenExtractionPayload,
  createDesignTokenStyleDeletePayload,
  createDesignTokenStyleInputs,
  createDesignTokenStyleUpdatePayload,
  createStyleDeclarationDeletePayload,
  createStyleDeclarationUpdatePayload,
  createStyleSourceSelectionAddPatch,
  createStyleSourceSelectionAddPlan,
  createStyleSourceSelectionAttachPayload,
  createStyleSourceSelectionDetachPayload,
  createStyleSourceSelectionRemovePatch,
  createStyleSourceSelectionRemovePlan,
  createStyleValueReplacementPayload,
  createTokenStyleSource,
  cssStyleUpdateInput,
  cssVariableValueInput,
  designTokenCreateInput,
  createAttachedDesignTokens,
  createDesignTokens,
  findDesignToken,
  findCssVariableUsagesByInstance,
  getDefinedCssVariableNames,
  getCssVariableDefinitionsByVariable,
  getInstanceIdByStyleSourceId,
  getReferencedCssVariables,
  getStyleSourceInsertionIndex,
  getStyleDeclarations,
  listTagStyles,
  getUnusedCssVariableNames,
  performCssVariableRename,
  renameCssVariable,
  deleteGlobalKeyframes,
  listGlobalKeyframes,
  renameGlobalKeyframes,
  serializeCssVariables,
  createSelectedStyleDeclarationDeletePayload,
  createSelectedStyleDeclarationUpdatePayload,
  styleDeleteInput,
  styleReplaceInput,
  styleUpdateDeclarationsInput,
  styleUpdateInput,
  selectedStyleUpdateDeclarationsInput,
  cssVariableDefineInput,
  defineCssVariables,
  replaceStyleValues,
  deleteDesignTokenStyles,
  deleteSelectedStyleDeclarations,
  deleteStyleSources,
  deleteStyleDeclarations,
  clearStyleSourceStyles,
  convertLocalStyleSourceToToken,
  duplicateStyleSource,
  renameStyleSource,
  reorderStyleSources,
  setStyleSourceLock,
  updateDesignTokenStyles,
  updateSelectedStyleDeclarations,
  updateStyleDeclarations,
  validateCssVariableNameWithStyles,
  validateStyleSourceName,
  updateVarReferencesInProps,
} from "./styles";
import { getInputSchemaMetadata } from "../contracts/input-schema";
import { applyBuilderPatchTransactions } from "../state/patch";
import { getZodValidationIssues } from "./errors";
import {
  addStyleSourceToInstanceMutable,
  createLocalStyleSourcePatchPlan,
  createLocalStyleSourcePlan,
  createStyleDecl as createStyleDeclValue,
  createStyleDeclsFromInput,
  deleteLocalStyleSourcesMutable,
  deleteStyleDeclMutable,
  deleteStyleSourceMutable,
  deleteStyleSourcesMutable,
  findDuplicateTokens,
  findUnusedTokens,
  getStyleSourceUsages,
  getLocalStyleSourceId,
  getLocalStyleSourceIdWithCreated,
  getOrCreateLocalStyleSourceIdMutable,
  getStyleDeclKeyFromInput,
  isStyleSourceLocked,
  removeStyleSourceFromInstanceMutable,
  renameStyleSourceMutable,
  serializeDesignTokens,
  setStyleDeclMutable,
  toggleStyleSourceLockMutable,
  updateStyleDecl,
  validateAndRenameStyleSource,
} from "./styles";

test("rejects client-supplied design token ids", () => {
  expect(
    designTokenCreateInput.safeParse({
      tokenId: "client-token-id",
      name: "Primary",
    }).success
  ).toBe(false);
});

const localStyleSource: StyleSource = {
  type: "local",
  id: "local-style-source",
};
const displayStyle: StyleDecl = {
  breakpointId: "base",
  styleSourceId: "local-style-source",
  property: "display",
  value: { type: "keyword", value: "flex" },
};
const displayStyleKey = getStyleDeclKey(displayStyle);

describe("selected style declaration payloads", () => {
  test("normalizes CSS property names in selected style declarations", () => {
    const fontSizeStyle: StyleDecl = {
      breakpointId: "base",
      styleSourceId: localStyleSource.id,
      property: "fontSize",
      value: { type: "unit", value: 24, unit: "px" },
    };
    const fontSizeStyleKey = getStyleDeclKey(fontSizeStyle);

    expect(
      createSelectedStyleDeclarationUpdatePayload({
        updates: [
          {
            instanceId: "box",
            styleSource: localStyleSource,
            styleSourceId: localStyleSource.id,
            property: "font-size",
            value: { type: "unit", value: 24, unit: "px" },
          },
        ],
        styleSources: new Map([[localStyleSource.id, localStyleSource]]),
        styleSourceSelections: [],
        styles: [],
      })
    ).toMatchObject({
      styleKeys: [fontSizeStyleKey],
      payload: expect.arrayContaining([
        {
          namespace: "styles",
          patches: [
            {
              op: "add",
              path: [fontSizeStyleKey],
              value: fontSizeStyle,
            },
          ],
        },
      ]),
    });
  });

  test("omits styleSources patch when the selected style source is already unchanged", () => {
    const { payload } = createSelectedStyleDeclarationUpdatePayload({
      updates: [
        {
          instanceId: "box",
          styleSource: localStyleSource,
          styleSourceId: localStyleSource.id,
          breakpoint: "base",
          property: "animation-name",
          value: {
            type: "layers",
            value: [{ type: "unparsed", value: "fadeIn" }],
          },
        },
      ],
      styleSources: new Map([[localStyleSource.id, localStyleSource]]),
      styleSourceSelections: [
        { instanceId: "box", values: [localStyleSource.id] },
      ],
      styles: [],
    });

    expect(payload.some((change) => change.namespace === "styleSources")).toBe(
      false
    );
    expect(
      payload.some((change) => change.namespace === "styleSourceSelections")
    ).toBe(false);
    expect(payload).toEqual([
      {
        namespace: "styles",
        patches: [
          {
            op: "add",
            path: ["local-style-source:base:animationName:"],
            value: {
              styleSourceId: localStyleSource.id,
              breakpointId: "base",
              property: "animationName",
              value: {
                type: "layers",
                value: [{ type: "unparsed", value: "fadeIn" }],
              },
            },
          },
        ],
      },
    ]);
  });

  test("creates selected style source, selection, and declaration patches", () => {
    expect(
      createSelectedStyleDeclarationUpdatePayload({
        updates: [
          {
            instanceId: "box",
            styleSource: localStyleSource,
            styleSourceId: localStyleSource.id,
            breakpoint: "base",
            property: "display",
            value: { type: "keyword", value: "flex" },
            listed: true,
          },
        ],
        styleSources: new Map(),
        styleSourceSelections: [],
        styles: [],
      })
    ).toEqual({
      styleKeys: [displayStyleKey],
      payload: [
        {
          namespace: "styleSources",
          patches: [
            {
              op: "add",
              path: ["local-style-source"],
              value: localStyleSource,
            },
          ],
        },
        {
          namespace: "styleSourceSelections",
          patches: [
            {
              op: "add",
              path: ["box"],
              value: { instanceId: "box", values: ["local-style-source"] },
            },
          ],
        },
        {
          namespace: "styles",
          patches: [
            {
              op: "add",
              path: [displayStyleKey],
              value: {
                ...displayStyle,
                listed: true,
              },
            },
          ],
        },
      ],
    });
  });

  test("appends new selections once in order across missing and empty selections", () => {
    const empty = { instanceId: "empty", values: [] };
    const { payload } = createSelectedStyleDeclarationUpdatePayload({
      styleSources: new Map(),
      styleSourceSelections: [empty],
      styles: [],
      updates: ["box", "empty"].flatMap((instanceId) =>
        ["a", "b", "a"].map((styleSourceId) => ({
          instanceId,
          styleSourceId,
          styleSource: token(styleSourceId, styleSourceId),
          property: "color",
          value: { type: "keyword" as const, value: "red" },
        }))
      ),
    });
    expect(
      payload.find((change) => change.namespace === "styleSourceSelections")
        ?.patches
    ).toEqual([
      { op: "add", path: ["box"], value: { instanceId: "box", values: ["a"] } },
      { op: "add", path: ["box", "values", 1], value: "b" },
      { op: "add", path: ["empty", "values", 0], value: "a" },
      { op: "add", path: ["empty", "values", 1], value: "b" },
    ]);
    expect(empty.values).toEqual([]);
  });

  test("creates selected declaration delete payload", () => {
    const selection: StyleSourceSelection = {
      instanceId: "box",
      values: ["local-style-source"],
    };

    expect(
      createSelectedStyleDeclarationDeletePayload({
        deletions: [
          {
            styleSourceId: localStyleSource.id,
            breakpoint: "base",
            property: "display",
          },
        ],
        styles: [displayStyle],
      })
    ).toEqual({
      styleKeys: [displayStyleKey],
      payload: [
        {
          namespace: "styles",
          patches: [{ op: "remove", path: [displayStyleKey] }],
        },
      ],
    });
    expect(selection.values).toEqual(["local-style-source"]);
  });
});

describe("local style declaration payloads", () => {
  test("preserves listed flag", () => {
    expect(
      createStyleDeclarationUpdatePayload({
        updates: [
          {
            instanceId: "box",
            breakpoint: "base",
            property: "display",
            value: { type: "keyword", value: "flex" },
            listed: true,
          },
        ],
        styleSources: new Map(),
        styleSourceSelections: [],
        styles: [],
        createId: () => "local-style-source",
      }).payload
    ).toEqual([
      {
        namespace: "styleSources",
        patches: [
          {
            op: "add",
            path: ["local-style-source"],
            value: localStyleSource,
          },
        ],
      },
      {
        namespace: "styleSourceSelections",
        patches: [
          {
            op: "add",
            path: ["box"],
            value: { instanceId: "box", values: ["local-style-source"] },
          },
        ],
      },
      {
        namespace: "styles",
        patches: [
          {
            op: "add",
            path: [displayStyleKey],
            value: { ...displayStyle, listed: true },
          },
        ],
      },
    ]);
  });

  test("coalesces duplicate updates for a new declaration", () => {
    expect(
      createStyleDeclarationUpdatePayload({
        updates: [
          {
            instanceId: "box",
            breakpoint: "base",
            property: "display",
            value: { type: "keyword", value: "block" },
          },
          {
            instanceId: "box",
            breakpoint: "base",
            property: "display",
            value: { type: "keyword", value: "grid" },
          },
        ],
        styleSources: new Map(),
        styleSourceSelections: [],
        styles: [],
        createId: () => "local-style-source",
      })
    ).toEqual({
      styleKeys: [displayStyleKey],
      missingLocalStyleSourceInstanceIds: [],
      payload: [
        {
          namespace: "styleSources",
          patches: [
            {
              op: "add",
              path: ["local-style-source"],
              value: localStyleSource,
            },
          ],
        },
        {
          namespace: "styleSourceSelections",
          patches: [
            {
              op: "add",
              path: ["box"],
              value: { instanceId: "box", values: ["local-style-source"] },
            },
          ],
        },
        {
          namespace: "styles",
          patches: [
            {
              op: "add",
              path: [displayStyleKey],
              value: {
                ...displayStyle,
                value: { type: "keyword", value: "grid" },
              },
            },
          ],
        },
      ],
    });
  });

  test("coalesces duplicate updates for an existing declaration", () => {
    expect(
      createStyleDeclarationUpdatePayload({
        updates: [
          {
            instanceId: "box",
            breakpoint: "base",
            property: "display",
            value: { type: "keyword", value: "block" },
          },
          {
            instanceId: "box",
            breakpoint: "base",
            property: "display",
            value: { type: "keyword", value: "grid" },
          },
        ],
        styleSources: new Map([[localStyleSource.id, localStyleSource]]),
        styleSourceSelections: [
          { instanceId: "box", values: [localStyleSource.id] },
        ],
        styles: [displayStyle],
        createId: () => "unused",
      })
    ).toEqual({
      styleKeys: [displayStyleKey],
      missingLocalStyleSourceInstanceIds: [],
      payload: [
        {
          namespace: "styles",
          patches: [
            {
              op: "replace",
              path: [displayStyleKey],
              value: {
                ...displayStyle,
                value: { type: "keyword", value: "grid" },
              },
            },
          ],
        },
      ],
    });
  });
});
const createCssVariableStyleDecl = (
  styleSourceId: string,
  property: string,
  value: string
): StyleDecl => ({
  styleSourceId,
  breakpointId: "base",
  property: property as StyleProperty,
  value: { type: "unparsed", value },
});

const createCssVariableId = () => "new-local";

describe("css variable usage", () => {
  test("parses css variable values used by the API", () => {
    expect(cssVariableValueInput.parse("10px")).toBe("10px");
    expect(
      cssVariableValueInput.parse({ type: "keyword", value: "red" })
    ).toEqual({
      type: "keyword",
      value: "red",
    });
  });

  test("rejects structured hex colors outside the normalized range", () => {
    const result = cssVariableValueInput.safeParse({
      type: "color",
      colorSpace: "hex",
      components: [45, 55, 72],
      alpha: 1,
    });

    expect(result.success).toBe(false);
    if (result.success === false) {
      expect(result.error.issues).toEqual([
        expect.objectContaining({
          path: ["components"],
          message:
            'Hex color components must be numbers from 0 to 1. Pass a CSS string such as "#2d3748" when using 0-255 hex values.',
        }),
      ]);
    }
  });

  test("accepts normalized structured hex colors and CSS color strings", () => {
    expect(
      cssVariableValueInput.safeParse({
        type: "color",
        colorSpace: "hex",
        components: [45 / 255, 55 / 255, 72 / 255],
        alpha: 1,
      }).success
    ).toBe(true);
    expect(cssVariableValueInput.safeParse("#2d3748").success).toBe(true);
  });

  test("rejects structured hex alpha outside the normalized range", () => {
    const result = cssVariableValueInput.safeParse({
      type: "color",
      colorSpace: "hex",
      components: [0.1, 0.2, 0.3],
      alpha: 255,
    });

    expect(result.success).toBe(false);
    if (result.success === false) {
      expect(result.error.issues).toEqual([
        expect.objectContaining({
          path: ["alpha"],
          message: "Hex color alpha must be a number from 0 to 1.",
        }),
      ]);
    }
  });

  test("finds defined css variable names", () => {
    expect(
      getDefinedCssVariableNames([
        createCssVariableStyleDecl("local", "--color", "red"),
        createCssVariableStyleDecl("local", "color", "var(--color)"),
      ])
    ).toEqual(new Set(["--color"]));
  });

  test("maps style sources to owning instances", () => {
    expect(
      getInstanceIdByStyleSourceId([
        { instanceId: "box", values: ["token", "local"] },
      ])
    ).toEqual(
      new Map([
        ["token", "box"],
        ["local", "box"],
      ])
    );
  });

  test("finds css variable usage counts and owning instances", () => {
    const styles = [
      createCssVariableStyleDecl("local-1", "--color", "red"),
      createCssVariableStyleDecl("local-2", "color", "var(--color)"),
    ];
    const props = [
      {
        id: "prop",
        instanceId: "embed",
        name: "code",
        type: "string",
        value: "var(--color)",
      },
    ] as const;

    expect(
      findCssVariableUsagesByInstance({
        styleSourceSelections: [
          { instanceId: "box", values: ["local-1"] },
          { instanceId: "text", values: ["local-2"] },
        ],
        styles,
        props,
      })
    ).toEqual({
      counts: new Map([["--color", 2]]),
      instances: new Map([["--color", new Set(["text", "embed"])]]),
    });
  });

  test("collects css variable references in edge-case strings", () => {
    const regex = createCssVariableNamesRegex(
      new Set([
        "--color",
        "--color-dark",
        "--spacing",
        "--opacity",
        "--special-$name",
      ])
    );

    expect(
      collectCssVariableReferences(
        "var(--color) var(--color-dark) var(--color-darker)",
        regex
      )
    ).toEqual(new Set(["--color", "--color-dark"]));
    expect(
      collectCssVariableReferences(
        "calc(100%-var(--spacing)) linear-gradient(red var(--opacity)%)",
        regex
      )
    ).toEqual(new Set(["--spacing", "--opacity"]));
    expect(collectCssVariableReferences("var(--special-$name)", regex)).toEqual(
      new Set(["--special-$name"])
    );
    expect(
      collectCssVariableReferences("var(--ancestor, var(--fallback))")
    ).toEqual(new Set(["--ancestor", "--fallback"]));
  });

  test("finds css variable definitions and references", () => {
    const styles = [
      createCssVariableStyleDecl("local-1", "--color", "red"),
      createCssVariableStyleDecl("local-2", "color", "var(--color)"),
    ];
    const props = [
      {
        id: "prop",
        instanceId: "embed",
        name: "code",
        type: "string",
        value: "var(--color)",
      },
    ] as const;

    expect(
      getCssVariableDefinitionsByVariable({
        styleSourceSelections: [
          { instanceId: "box", values: ["local-1"] },
          { instanceId: "text", values: ["local-2"] },
        ],
        styles,
      })
    ).toEqual(new Map([["--color", new Set(["box"])]]));
    expect(getReferencedCssVariables({ styles, props })).toEqual(
      new Set(["--color"])
    );
  });

  test("renames css variables in style definitions, nested values, and embed props", () => {
    const styles = new Map<string, StyleDecl>([
      [
        "local:base:--spacing:",
        createCssVariableStyleDecl("local", "--spacing", "10px"),
      ],
      [
        "local:base:padding:",
        {
          ...createCssVariableStyleDecl("local", "padding", "unused"),
          value: { type: "var", value: "spacing" },
        },
      ],
      [
        "local:base:filter:",
        {
          ...createCssVariableStyleDecl("local", "filter", "unused"),
          value: {
            type: "layers",
            value: [
              {
                type: "function",
                name: "drop-shadow",
                args: {
                  type: "tuple",
                  value: [
                    { type: "unit", value: 0, unit: "px" },
                    { type: "var", value: "spacing" },
                  ],
                },
              },
            ],
          } as StyleValue,
        },
      ],
      [
        "local:base:width:",
        createCssVariableStyleDecl(
          "local",
          "width",
          "calc(100% - var(--spacing))"
        ),
      ],
    ]);
    const props = new Map<string, Prop>([
      [
        "embed-code",
        {
          id: "embed-code",
          instanceId: "embed",
          name: "code",
          type: "string",
          value: ".x{padding:var(--spacing);margin:var(--spacing, 1rem)}",
        },
      ],
    ]);

    const renamedStyles = performCssVariableRename(
      styles,
      "--spacing",
      "--space"
    );
    const renamedProps = updateVarReferencesInProps(
      props,
      "--spacing",
      "--space"
    );

    expect(renamedStyles.has("local:base:--space:")).toBe(true);
    expect(renamedStyles.get("local:base:padding:")?.value).toEqual({
      type: "var",
      value: "space",
    });
    expect(renamedStyles.get("local:base:width:")?.value).toEqual({
      type: "unparsed",
      value: "calc(100% - var(--space))",
    });
    expect(
      JSON.stringify(renamedStyles.get("local:base:filter:")?.value)
    ).toContain('"value":"space"');
    expect(renamedProps.get("embed-code")?.value).toBe(
      ".x{padding:var(--space);margin:var(--space, 1rem)}"
    );
  });

  test("finds unused css variables from definitions and references", () => {
    expect(
      getUnusedCssVariableNames({
        definitionsByVariable: new Map([
          ["--used", new Set(["box"])],
          ["--unused", new Set(["box"])],
        ]),
        referencedVariables: new Set(["--used"]),
      })
    ).toEqual(new Set(["--unused"]));
  });

  test("validates css variable names", () => {
    expect(
      validateCssVariableNameWithStyles({
        name: "",
        styles: [],
      })
    ).toEqual({
      type: "required",
      message: "CSS variable name cannot be empty",
    });
    expect(
      validateCssVariableNameWithStyles({
        name: "color",
        styles: [],
      })
    ).toEqual({
      type: "invalid",
      message: 'CSS variable name must start with "--"',
    });
    expect(
      validateCssVariableNameWithStyles({
        name: "--color",
        styles: [createCssVariableStyleDecl("local", "--color", "red")],
      })
    ).toEqual({
      type: "duplicate",
      message: 'CSS variable "--color" already exists',
    });
    expect(
      validateCssVariableNameWithStyles({
        name: "--color",
        currentProperty: "--color",
        styles: [createCssVariableStyleDecl("local", "--color", "red")],
      })
    ).toBeUndefined();
  });

  test("serializes css variables with scope and usage", () => {
    expect(
      serializeCssVariables({
        styles: [
          createCssVariableStyleDecl("local", "--color", "red"),
          createCssVariableStyleDecl("local", "color", "var(--color)"),
        ],
        props: [
          {
            id: "prop",
            instanceId: "box",
            name: "code",
            type: "string",
            value: "var(--color)",
          },
        ],
        styleSourceSelections: [{ instanceId: "box", values: ["local"] }],
        withUsage: true,
      })
    ).toEqual({
      vars: [
        {
          name: "--color",
          value: "red",
          scope: "box",
          usageCount: 2,
        },
      ],
    });
  });

  test("creates root css variable define payload with local style source", () => {
    const result = createCssVariableRootDefinePayload({
      rootInstanceId: "body",
      vars: { "--color": "red" },
      styleSources: new Map(),
      styleSourceSelections: [],
      styles: [],
      createId: createCssVariableId,
    });

    const localStyleSourceId = result.styleKeys[0]?.split(":")[0];
    expect(localStyleSourceId).toEqual(expect.any(String));
    expect(result).toEqual({
      payload: [
        {
          namespace: "styleSources",
          patches: [
            {
              op: "add",
              path: [localStyleSourceId],
              value: { type: "local", id: localStyleSourceId },
            },
          ],
        },
        {
          namespace: "styleSourceSelections",
          patches: [
            {
              op: "add",
              path: ["body"],
              value: { instanceId: "body", values: [localStyleSourceId] },
            },
          ],
        },
        {
          namespace: "styles",
          patches: [
            {
              op: "add",
              path: [`${localStyleSourceId}:base:--color:`],
              value: {
                styleSourceId: localStyleSourceId,
                breakpointId: "base",
                property: "--color",
                value: { type: "unparsed", value: "red" },
              },
            },
          ],
        },
      ],
      names: ["--color"],
      conflicts: [],
      styleKeys: [`${localStyleSourceId}:base:--color:`],
      missingRootStyleSource: false,
    });
  });

  test("reports css variable define conflicts and overwrites when requested", () => {
    const existing = createCssVariableStyleDecl("local", "--color", "red");
    expect(
      createCssVariableRootDefinePayload({
        rootInstanceId: "body",
        vars: { "--color": "blue" },
        styleSources: new Map([["local", { id: "local", type: "local" }]]),
        styleSourceSelections: [{ instanceId: "body", values: ["local"] }],
        styles: [existing],
        createId: createCssVariableId,
      }).conflicts
    ).toEqual(["--color"]);

    expect(
      createCssVariableRootDefinePayload({
        rootInstanceId: "body",
        vars: { "--color": "blue" },
        styleSources: new Map([["local", { id: "local", type: "local" }]]),
        styleSourceSelections: [{ instanceId: "body", values: ["local"] }],
        styles: [existing],
        overwrite: true,
        createId: createCssVariableId,
      }).payload
    ).toEqual([
      {
        namespace: "styles",
        patches: [
          {
            op: "replace",
            path: ["local:base:--color:"],
            value: {
              ...existing,
              value: { type: "unparsed", value: "blue" },
            },
          },
        ],
      },
    ]);
  });

  test("scopes css variable conflicts to the root source and breakpoint", () => {
    const result = createCssVariableRootDefinePayload({
      rootInstanceId: "body",
      vars: { "--color": "blue" },
      styleSources: new Map([
        ["root-local", { id: "root-local", type: "local" }],
      ]),
      styleSourceSelections: [{ instanceId: "body", values: ["root-local"] }],
      styles: [
        createCssVariableStyleDecl("component-local", "--color", "red"),
        {
          ...createCssVariableStyleDecl("root-local", "--color", "green"),
          breakpointId: "mobile",
        },
      ],
      createId: createCssVariableId,
    });

    expect(result.conflicts).toEqual([]);
    expect(result.styleKeys).toEqual(["root-local:base:--color:"]);
  });

  test("creates css variable delete patches and reports references", () => {
    const styles = [
      createCssVariableStyleDecl("local", "--color", "red"),
      createCssVariableStyleDecl("local", "color", "var(--color)"),
    ];
    expect(
      createCssVariableDeletePayload({
        names: ["--color"],
        styles,
        props: [],
      })
    ).toEqual({
      payload: [],
      styleKeys: [],
      referenced: ["--color"],
    });

    expect(
      createCssVariableDeletePayload({
        names: ["--color"],
        styles,
        props: [],
        force: true,
      })
    ).toEqual({
      payload: [
        {
          namespace: "styles",
          patches: [{ op: "remove", path: ["local:base:--color:"] }],
        },
      ],
      styleKeys: ["local:base:--color:"],
      referenced: [],
    });
  });

  test("creates css variable delete patches from style iterators", () => {
    const styles = new Map([
      [
        "local:base:--color:",
        createCssVariableStyleDecl("local", "--color", "red"),
      ],
    ]);

    expect(
      createCssVariableDeletePayload({
        names: ["--color"],
        styles: styles.values(),
        props: [],
      })
    ).toEqual({
      payload: [
        {
          namespace: "styles",
          patches: [{ op: "remove", path: ["local:base:--color:"] }],
        },
      ],
      styleKeys: ["local:base:--color:"],
      referenced: [],
    });
  });

  test("creates scoped css variable reference rewrite patches", () => {
    expect(
      createCssVariableReferenceRewritePayload({
        replacements: { "--old": "--new" },
        scopeRegex: /^box$/,
        styles: [
          createCssVariableStyleDecl("local", "color", "var(--old)"),
          createCssVariableStyleDecl("other-local", "color", "var(--old)"),
        ],
        props: [
          {
            id: "prop",
            instanceId: "box",
            name: "code",
            type: "string",
            value: "var(--old)",
          },
        ],
        styleSourceSelections: [
          { instanceId: "box", values: ["local"] },
          { instanceId: "other", values: ["other-local"] },
        ],
      })
    ).toEqual({
      payload: [
        {
          namespace: "styles",
          patches: [
            {
              op: "replace",
              path: ["local:base:color:"],
              value: createCssVariableStyleDecl("local", "color", "var(--new)"),
            },
          ],
        },
        {
          namespace: "props",
          patches: [
            {
              op: "replace",
              path: ["prop"],
              value: {
                id: "prop",
                instanceId: "box",
                name: "code",
                type: "string",
                value: "var(--new)",
              },
            },
          ],
        },
      ],
      styleKeys: ["local:base:color:"],
      propIds: ["prop"],
    });
  });
});
enableMapSet();

const getIdValuePair = <T extends { id: string }>(item: T) =>
  [item.id, item] as const;

const toMap = <T extends { id: string }>(list: T[]) =>
  new Map(list.map(getIdValuePair));

const createStyleDecl = (
  styleSourceId: string,
  breakpointId: string,
  property: StyleProperty,
  value: StyleValue | string
): StyleDecl => ({
  styleSourceId,
  breakpointId,
  property,
  value: typeof value === "string" ? { type: "unparsed", value } : value,
});

const createStyleDeclMap = (styles: StyleDecl[]) =>
  new Map(
    styles.map((style) => [
      `${style.styleSourceId}:${style.breakpointId}:${style.property}:${style.state ?? ""}`,
      style,
    ])
  );

const createId = () => "new-id";

const baseBreakpoints = toMap<Breakpoint>([{ id: "base", label: "base" }]);
const runtimeBreakpoints = toMap<Breakpoint>([
  { id: "desktop", label: "Base" },
  { id: "mobile", label: "Mobile", maxWidth: 767 },
]);
const token = (
  id: string,
  name = "Token",
  rest: Partial<Extract<StyleSource, { type: "token" }>> = {}
): Extract<StyleSource, { type: "token" }> => ({
  type: "token",
  id,
  name,
  ...rest,
});
const local = (id: string): Extract<StyleSource, { type: "local" }> => ({
  type: "local",
  id,
});

const sources = (items: StyleSource[]) => toMap<StyleSource>(items);

const instance = (id: string): Instance => ({
  type: "instance",
  id,
  component: "ws:element",
  children: [],
});

describe("runtime style operations", () => {
  test("rejects an unknown breakpoint coordinate", () => {
    const result = styleUpdateInput.safeParse({
      instanceId: "box",
      property: "padding",
      value: { type: "keyword", value: "8px" },
      breakpointId: "mobile",
    });

    expect(result.success).toBe(false);
    if (result.success) {
      throw new Error("Expected the unknown breakpoint field to be rejected");
    }
    expect(
      getZodValidationIssues(
        result.error,
        getInputSchemaMetadata(styleUpdateInput).inputJsonSchema
      )
    ).toEqual([
      expect.objectContaining({
        code: "unrecognized_keys",
        path: ["breakpointId"],
        constraint: "recognized_keys_only",
      }),
    ]);
  });

  test.each([
    ":hover, body",
    "body:hover",
    ":hover + .tooltip",
    ":hover ~ .tooltip",
  ])("rejects unsupported state selectors when writing: %s", (state) => {
    expect(
      styleUpdateInput.safeParse({
        instanceId: "box",
        property: "color",
        value: { type: "keyword", value: "red" },
        state,
      })
    ).toMatchObject({ success: false });
    expect(
      designTokenCreateInput.safeParse({
        name: "Primary",
        declarations: [
          {
            property: "color",
            value: { type: "keyword", value: "red" },
            state,
          },
        ],
      })
    ).toMatchObject({ success: false });
    expect(
      selectedStyleUpdateDeclarationsInput.safeParse({
        updates: [
          {
            instanceId: "box",
            styleSourceId: "token",
            property: "color",
            value: { type: "keyword", value: "red" },
            state,
          },
        ],
      })
    ).toMatchObject({ success: false });
  });

  test.each([":hover .button", ":hover > .icon"])(
    "accepts a state targeting descendants in shared style inputs: %s",
    (state) => {
      expect(
        styleUpdateInput.safeParse({
          instanceId: "box",
          property: "color",
          value: { type: "keyword", value: "red" },
          state,
        }).success
      ).toBe(true);
      expect(
        designTokenCreateInput.safeParse({
          name: "Primary",
          declarations: [
            {
              property: "color",
              value: { type: "keyword", value: "red" },
              state,
            },
          ],
        }).success
      ).toBe(true);
      expect(
        selectedStyleUpdateDeclarationsInput.safeParse({
          updates: [
            {
              instanceId: "box",
              styleSourceId: "token",
              property: "color",
              value: { type: "keyword", value: "red" },
              state,
            },
          ],
        }).success
      ).toBe(true);
    }
  );

  test("accepts an invalid state as an existing declaration deletion coordinate", () => {
    expect(
      styleDeleteInput.safeParse({
        instanceId: "box",
        property: "color",
        state: "::-webkit-search-cancel-button",
      })
    ).toMatchObject({ success: true });
  });

  test.each([
    [":hover .button", ".box:hover .button"],
    [":focus-within input", ".box:focus-within input"],
    [
      "[data-state=open] > [data-part=content]",
      ".box[data-state=open] > [data-part=content]",
    ],
  ])(
    "renders descendant states in generated CSS: %s",
    (state, generatedSelector) => {
      const sheet = createRegularStyleSheet();
      const rule = sheet.addNestingRule(".box");
      rule.setDeclaration({
        breakpoint: "desktop",
        selector: state,
        property: "borderTopColor",
        value: { type: "keyword", value: "currentcolor" },
      });
      expect(rule.toString({ breakpoint: "desktop" })).toContain(
        `${generatedSelector} {\n  border-top-color: currentcolor\n}`
      );
    }
  );

  test("rejects declarations for unknown breakpoints", () => {
    expect(() =>
      updateStyleDeclarations(
        {
          breakpoints: runtimeBreakpoints,
          instances: toMap([instance("box")]),
          styles: new Map(),
          styleSources: sources([local("local")]),
          styleSourceSelections: new Map([
            ["box", { instanceId: "box", values: ["local"] }],
          ]),
        },
        {
          updates: [
            {
              instanceId: "box",
              property: "color",
              value: { type: "keyword", value: "red" },
              breakpoint: "missing",
            },
          ],
        },
        { createId }
      )
    ).toThrow("Breakpoint not found");
  });

  test("does not treat a custom condition as the base breakpoint", () => {
    const mutation = updateStyleDeclarations(
      {
        breakpoints: toMap<Breakpoint>([
          {
            id: "dark",
            label: "Dark",
            condition: "(prefers-color-scheme: dark)",
          },
          { id: "base", label: "Base" },
        ]),
        instances: toMap([instance("box")]),
        styles: new Map(),
        styleSources: sources([local("local")]),
        styleSourceSelections: new Map([
          ["box", { instanceId: "box", values: ["local"] }],
        ]),
      },
      {
        updates: [
          {
            instanceId: "box",
            property: "color",
            value: { type: "keyword", value: "red" },
          },
        ],
      },
      { createId }
    );

    expect(mutation.result.styleKeys).toEqual(["local:base:color:"]);
  });

  test("update styles uses the project base breakpoint when omitted", () => {
    const mutation = updateStyleDeclarations(
      {
        breakpoints: runtimeBreakpoints,
        instances: toMap([instance("box")]),
        styles: new Map(),
        styleSources: sources([local("local")]),
        styleSourceSelections: new Map([
          ["box", { instanceId: "box", values: ["local"] }],
        ]),
      },
      {
        updates: [
          {
            instanceId: "box",
            property: "font-size",
            value: { type: "unit", value: 24, unit: "px" },
          },
        ],
      },
      { createId }
    );

    expect(mutation.result.styleKeys).toEqual(["local:desktop:fontSize:"]);
  });

  test("delete styles uses the project base breakpoint when omitted", () => {
    const mutation = deleteStyleDeclarations(
      {
        breakpoints: runtimeBreakpoints,
        instances: toMap([instance("box")]),
        styles: createStyleDeclMap([
          createStyleDecl("local", "desktop", "fontSize", {
            type: "unit",
            value: 24,
            unit: "px",
          }),
        ]),
        styleSources: sources([local("local")]),
        styleSourceSelections: new Map([
          ["box", { instanceId: "box", values: ["local"] }],
        ]),
      },
      { deletions: [{ instanceId: "box", property: "font-size" }] }
    );

    expect(mutation.result.styleKeys).toEqual(["local:desktop:fontSize:"]);
  });

  test("design token styles use the project base breakpoint when omitted", () => {
    const createMutation = createDesignTokens(
      {
        breakpoints: runtimeBreakpoints,
        styles: new Map(),
        styleSources: new Map(),
        styleSourceSelections: new Map(),
      },
      {
        tokens: [
          {
            name: "Primary",
            styles: { color: { type: "keyword", value: "red" } },
          },
        ],
      },
      { createId }
    );
    expect(createMutation.payload).toContainEqual({
      namespace: "styles",
      patches: [
        {
          op: "add",
          path: ["new-id:desktop:color:"],
          value: createStyleDecl("new-id", "desktop", "color", {
            type: "keyword",
            value: "red",
          }),
        },
      ],
    });

    const updateMutation = updateDesignTokenStyles(
      {
        breakpoints: runtimeBreakpoints,
        styles: new Map(),
        styleSources: sources([token("token", "Primary")]),
        styleSourceSelections: new Map(),
      },
      {
        designTokenId: "token",
        updates: [
          {
            property: "font-size",
            value: { type: "unit", value: 16, unit: "px" },
          },
        ],
      }
    );
    expect(updateMutation.result.styleKeys).toEqual([
      "token:desktop:fontSize:",
    ]);

    const deleteMutation = deleteDesignTokenStyles(
      {
        breakpoints: runtimeBreakpoints,
        styles: createStyleDeclMap([
          createStyleDecl("token", "desktop", "fontSize", {
            type: "unit",
            value: 16,
            unit: "px",
          }),
        ]),
        styleSources: sources([token("token", "Primary")]),
        styleSourceSelections: new Map(),
      },
      { designTokenId: "token", deletions: [{ property: "font-size" }] }
    );
    expect(deleteMutation.result.styleKeys).toEqual([
      "token:desktop:fontSize:",
    ]);
  });

  test("parses CSS strings when creating design tokens", () => {
    const mutation = createDesignTokens(
      {
        breakpoints: runtimeBreakpoints,
        styles: new Map(),
        styleSources: new Map(),
        styleSourceSelections: new Map(),
      },
      { tokens: [{ name: "Primary", styles: { fontSize: "24px" } }] },
      { createId }
    );

    expect(mutation.payload).toContainEqual({
      namespace: "styles",
      patches: [
        {
          op: "add",
          path: ["new-id:desktop:fontSize:"],
          value: createStyleDecl("new-id", "desktop", "fontSize", {
            type: "unit",
            value: 24,
            unit: "px",
          }),
        },
      ],
    });
  });

  test("parses CSS strings when updating design token styles", () => {
    const mutation = updateDesignTokenStyles(
      {
        breakpoints: runtimeBreakpoints,
        styles: new Map(),
        styleSources: sources([token("token", "Layout")]),
        styleSourceSelections: new Map(),
      },
      {
        designTokenId: "token",
        updates: [
          {
            property: "max-width",
            value: "max(var(--x), calc(50% - 40rem))",
          },
        ],
      }
    );

    expect(mutation.payload).toContainEqual({
      namespace: "styles",
      patches: [
        {
          op: "add",
          path: ["token:desktop:maxWidth:"],
          value: createStyleDecl("token", "desktop", "maxWidth", {
            type: "unparsed",
            value: "max(var(--x), calc(50% - 40rem))",
          }),
        },
      ],
    });
  });

  test("creates and attaches design tokens atomically", () => {
    const mutation = createAttachedDesignTokens(
      {
        breakpoints: runtimeBreakpoints,
        instances: toMap([instance("box")]),
        styles: new Map(),
        styleSources: sources([local("local")]),
        styleSourceSelections: new Map([
          ["box", { instanceId: "box", values: ["local"] }],
        ]),
      },
      {
        tokens: [{ name: "Primary" }],
        instanceIds: ["box"],
      },
      { createId }
    );

    expect(mutation.result).toEqual({ tokenIds: ["new-id"] });
    expect(mutation.payload).toEqual([
      {
        namespace: "styleSources",
        patches: [
          {
            op: "add",
            path: ["new-id"],
            value: { type: "token", id: "new-id", name: "Primary" },
          },
        ],
      },
      {
        namespace: "styleSourceSelections",
        patches: [{ op: "add", path: ["box", "values", 0], value: "new-id" }],
      },
    ]);
  });

  test("creates and attaches design tokens to the virtual root instance", () => {
    const mutation = createAttachedDesignTokens(
      {
        breakpoints: runtimeBreakpoints,
        // The global root is virtual and is intentionally not persisted here.
        instances: new Map(),
        styles: new Map(),
        styleSources: sources([local("local")]),
        styleSourceSelections: new Map(),
      },
      {
        tokens: [{ name: "Primary" }],
        instanceIds: [ROOT_INSTANCE_ID],
      },
      { createId }
    );

    expect(mutation.result).toEqual({ tokenIds: ["new-id"] });
    expect(mutation.payload).toContainEqual({
      namespace: "styleSourceSelections",
      patches: [
        {
          op: "add",
          path: [ROOT_INSTANCE_ID],
          value: { instanceId: ROOT_INSTANCE_ID, values: ["new-id"] },
        },
      ],
    });
  });

  test("selected style source declarations use the project base breakpoint when omitted", () => {
    const instances = toMap([instance("box")]);
    const styleSources = sources([token("token", "Primary")]);
    const styleSourceSelections = new Map([
      ["box", { instanceId: "box", values: ["token"] }],
    ]);

    const updateMutation = updateSelectedStyleDeclarations(
      {
        breakpoints: runtimeBreakpoints,
        instances,
        styles: new Map(),
        styleSources,
        styleSourceSelections,
      },
      {
        updates: [
          {
            instanceId: "box",
            styleSourceId: "token",
            property: "color",
            value: { type: "keyword", value: "red" },
          },
        ],
      }
    );

    expect(updateMutation.result.styleKeys).toEqual(["token:desktop:color:"]);
    expect(updateMutation.payload).toContainEqual({
      namespace: "styles",
      patches: [
        {
          op: "add",
          path: ["token:desktop:color:"],
          value: createStyleDecl("token", "desktop", "color", {
            type: "keyword",
            value: "red",
          }),
        },
      ],
    });

    const deleteMutation = deleteSelectedStyleDeclarations(
      {
        breakpoints: runtimeBreakpoints,
        instances,
        styles: createStyleDeclMap([
          createStyleDecl("token", "desktop", "color", {
            type: "keyword",
            value: "red",
          }),
        ]),
        styleSources,
        styleSourceSelections,
      },
      {
        deletions: [
          {
            instanceId: "box",
            styleSourceId: "token",
            property: "color",
          },
        ],
      }
    );

    expect(deleteMutation.result.styleKeys).toEqual(["token:desktop:color:"]);
    expect(deleteMutation.payload).toEqual([
      {
        namespace: "styles",
        patches: [{ op: "remove", path: ["token:desktop:color:"] }],
      },
    ]);
  });

  test("editing a tag token creates a global source without attaching it", () => {
    const id = getTagStyleId("button");
    const mutation = updateSelectedStyleDeclarations(
      {
        breakpoints: runtimeBreakpoints,
        instances: toMap([instance("button-instance")]),
        styles: new Map(),
        styleSources: new Map(),
        styleSourceSelections: new Map(),
      },
      {
        updates: [
          {
            instanceId: "button-instance",
            styleSourceId: id,
            property: "color",
            value: { type: "keyword", value: "red" },
            state: ":hover",
          },
        ],
      }
    );

    expect(mutation.payload).toContainEqual({
      namespace: "styleSources",
      patches: [
        {
          op: "add",
          path: [id],
          value: { type: "tag", id, tag: "button" },
        },
      ],
    });
    expect(mutation.payload).toContainEqual({
      namespace: "styles",
      patches: [
        expect.objectContaining({
          path: [`${id}:desktop:color::hover`],
          value: expect.objectContaining({
            styleSourceId: id,
            state: ":hover",
          }),
        }),
      ],
    });
    expect(
      mutation.payload.some(
        (change) => change.namespace === "styleSourceSelections"
      )
    ).toBe(false);
  });

  test("editing the html Tag style from Global root creates a global source", () => {
    const id = getTagStyleId("html");
    const mutation = updateSelectedStyleDeclarations(
      {
        breakpoints: runtimeBreakpoints,
        instances: new Map(),
        styles: new Map(),
        styleSources: new Map(),
        styleSourceSelections: new Map(),
      },
      {
        updates: [
          {
            instanceId: ROOT_INSTANCE_ID,
            styleSourceId: id,
            property: "color",
            value: { type: "keyword", value: "red" },
          },
        ],
      }
    );

    expect(mutation.payload).toContainEqual({
      namespace: "styleSources",
      patches: [
        { op: "add", path: [id], value: { type: "tag", id, tag: "html" } },
      ],
    });
    expect(
      mutation.payload.some(
        (change) => change.namespace === "styleSourceSelections"
      )
    ).toBe(false);
  });

  test("accepts a nested tag selector on a global Tag style", () => {
    const id = getTagStyleId("button");
    const mutation = updateSelectedStyleDeclarations(
      {
        breakpoints: runtimeBreakpoints,
        instances: toMap([instance("button-instance")]),
        styles: new Map(),
        styleSources: new Map(),
        styleSourceSelections: new Map(),
      },
      {
        updates: [
          {
            instanceId: "button-instance",
            styleSourceId: id,
            property: "color",
            value: { type: "keyword", value: "red" },
            state: " h2:hover",
          },
        ],
      }
    );
    expect(mutation.payload).toContainEqual({
      namespace: "styleSources",
      patches: [
        { op: "add", path: [id], value: { type: "tag", id, tag: "button" } },
      ],
    });
  });

  test("renames, locks, and deletes style sources", () => {
    const styleSources = sources([token("token", "Primary")]);

    const renameMutation = renameStyleSource(
      { styleSources },
      { styleSourceId: "token", name: "Brand" }
    );

    expect(renameMutation.payload).toEqual([
      {
        namespace: "styleSources",
        patches: [
          {
            op: "replace",
            path: ["token"],
            value: token("token", "Brand"),
          },
        ],
      },
    ]);

    const lockMutation = setStyleSourceLock(
      { styleSources },
      { styleSourceId: "token", locked: true }
    );

    expect(lockMutation.payload).toEqual([
      {
        namespace: "styleSources",
        patches: [
          {
            op: "replace",
            path: ["token"],
            value: token("token", "Primary", { locked: true }),
          },
        ],
      },
    ]);

    const deleteMutation = deleteStyleSources(
      {
        styles: createStyleDeclMap([
          createStyleDecl("token", "desktop", "color", {
            type: "keyword",
            value: "red",
          }),
          createStyleDecl("local", "desktop", "color", {
            type: "keyword",
            value: "blue",
          }),
        ]),
        styleSources: sources([token("token", "Primary"), local("local")]),
        styleSourceSelections: new Map([
          ["box", { instanceId: "box", values: ["token", "local"] }],
        ]),
      },
      { styleSourceIds: ["token"] }
    );

    expect(deleteMutation.payload).toEqual([
      {
        namespace: "styleSources",
        patches: [{ op: "remove", path: ["token"] }],
      },
      {
        namespace: "styleSourceSelections",
        patches: [{ op: "remove", path: ["box", "values", 0] }],
      },
      {
        namespace: "styles",
        patches: [{ op: "remove", path: ["token:desktop:color:"] }],
      },
    ]);
  });

  test("duplicates, converts, reorders, and clears style sources", () => {
    const instances = toMap([instance("box")]);
    const duplicateMutation = duplicateStyleSource(
      {
        instances,
        styles: createStyleDeclMap([
          createStyleDecl("token", "desktop", "color", {
            type: "keyword",
            value: "red",
          }),
        ]),
        styleSources: sources([token("token", "Primary"), local("local")]),
        styleSourceSelections: new Map([
          ["box", { instanceId: "box", values: ["token", "local"] }],
        ]),
      },
      { instanceId: "box", styleSourceId: "token" },
      { createId }
    );

    expect(duplicateMutation.result.styleSourceId).toEqual("new-id");
    expect(duplicateMutation.payload).toEqual([
      {
        namespace: "styleSources",
        patches: [
          {
            op: "add",
            path: ["new-id"],
            value: token("new-id", "Primary (copy)"),
          },
        ],
      },
      {
        namespace: "styleSourceSelections",
        patches: [
          {
            op: "add",
            path: ["box", "values", 1],
            value: "new-id",
          },
        ],
      },
      {
        namespace: "styles",
        patches: [
          {
            op: "add",
            path: ["new-id:desktop:color:"],
            value: createStyleDecl("new-id", "desktop", "color", {
              type: "keyword",
              value: "red",
            }),
          },
        ],
      },
    ]);

    expect(() =>
      duplicateStyleSource(
        {
          instances,
          styles: createStyleDeclMap([]),
          styleSources: sources([local("local")]),
          styleSourceSelections: new Map([
            ["box", { instanceId: "box", values: ["local"] }],
          ]),
        },
        { instanceId: "box", styleSourceId: "local" },
        { createId }
      )
    ).toThrow(
      "Local style sources cannot be duplicated. Convert the local style source to a design token first."
    );

    const convertMutation = convertLocalStyleSourceToToken(
      {
        instances,
        styleSources: new Map(),
        styleSourceSelections: new Map(),
      },
      { instanceId: "box", styleSourceId: "placeholder", name: "Local Copy" },
      { createId }
    );

    expect(convertMutation.result.styleSourceId).toEqual("new-id");
    expect(convertMutation.payload).toEqual([
      {
        namespace: "styleSources",
        patches: [
          {
            op: "add",
            path: ["new-id"],
            value: token("new-id", "Local Copy"),
          },
        ],
      },
      {
        namespace: "styleSourceSelections",
        patches: [
          {
            op: "add",
            path: ["box"],
            value: { instanceId: "box", values: ["new-id"] },
          },
        ],
      },
    ]);

    const reorderMutation = reorderStyleSources(
      {
        instances,
        styleSources: sources([token("token", "Primary"), local("local")]),
        styleSourceSelections: new Map([
          ["box", { instanceId: "box", values: ["token", "local"] }],
        ]),
      },
      { instanceId: "box", styleSourceIds: ["local", "token"] }
    );

    expect(reorderMutation.payload).toEqual([
      {
        namespace: "styleSourceSelections",
        patches: [
          {
            op: "replace",
            path: ["box", "values"],
            value: ["local", "token"],
          },
        ],
      },
    ]);

    const clearMutation = clearStyleSourceStyles(
      {
        styles: createStyleDeclMap([
          createStyleDecl("token", "desktop", "color", {
            type: "keyword",
            value: "red",
          }),
          createStyleDecl("local", "desktop", "color", {
            type: "keyword",
            value: "blue",
          }),
        ]),
        styleSources: sources([token("token", "Primary"), local("local")]),
      },
      { styleSourceId: "token" }
    );

    expect(clearMutation.payload).toEqual([
      {
        namespace: "styles",
        patches: [{ op: "remove", path: ["token:desktop:color:"] }],
      },
    ]);
  });

  test("defines css variables on the project root at the base breakpoint", () => {
    const mutation = defineCssVariables(
      {
        breakpoints: runtimeBreakpoints,
        styles: new Map(),
        styleSources: new Map(),
        styleSourceSelections: new Map(),
      },
      { vars: { "--color": "red" } },
      { createId }
    );

    expect(mutation.result).toEqual({
      names: ["--color"],
      scope: ROOT_INSTANCE_ID,
    });
    expect(mutation.payload).toContainEqual({
      namespace: "styleSourceSelections",
      patches: [
        {
          op: "add",
          path: [ROOT_INSTANCE_ID],
          value: {
            instanceId: ROOT_INSTANCE_ID,
            values: ["new-id"],
          },
        },
      ],
    });
    expect(mutation.payload).toContainEqual({
      namespace: "styles",
      patches: [
        {
          op: "add",
          path: ["new-id:desktop:--color:"],
          value: createStyleDecl("new-id", "desktop", "--color", {
            type: "unparsed",
            value: "red",
          }),
        },
      ],
    });
  });

  test("rejects keyframes values in defineCssVariables and malformed stop arrays in replaceStyleValues", () => {
    const keyframesValue = {
      type: "keyframes" as const,
      value: [
        {
          offset: 0,
          styles: {
            opacity: {
              type: "unit" as const,
              value: 0,
              unit: "number" as const,
            },
          },
        },
      ],
    };
    expect(
      cssVariableDefineInput.safeParse({
        vars: { "--anim": keyframesValue },
      }).success
    ).toBe(false);
    expect(() =>
      defineCssVariables(
        {
          breakpoints: runtimeBreakpoints,
          styles: new Map(),
          styleSources: new Map(),
          styleSourceSelections: new Map(),
        },
        { vars: { "--anim": keyframesValue } },
        { createId }
      )
    ).toThrow(/Keyframes style value requires a @keyframes property/i);

    const rootLocalId = "root-local";
    expect(() =>
      replaceStyleValues(
        {
          instances: new Map([
            [
              ROOT_INSTANCE_ID,
              {
                type: "instance",
                id: ROOT_INSTANCE_ID,
                component: "ws:root",
                children: [],
              },
            ],
          ]),
          styles: createStyleDeclMap([
            createStyleDecl(
              rootLocalId,
              "desktop",
              "@keyframes broken",
              keyframesValue
            ),
          ]),
          styleSources: new Map([
            [rootLocalId, { type: "local", id: rootLocalId }],
          ]),
          styleSourceSelections: new Map([
            [
              ROOT_INSTANCE_ID,
              { instanceId: ROOT_INSTANCE_ID, values: [rootLocalId] },
            ],
          ]),
        },
        {
          property: "@keyframes broken",
          fromValue: keyframesValue,
          toValue: {
            type: "keyframes",
            value: [{ offset: 0, styles: [] }],
          },
        }
      )
    ).toThrow(/Expected keyframes style value/i);
  });

  test("renames css variable definitions and references", () => {
    const mutation = renameCssVariable(
      {
        styles: createStyleDeclMap([
          createStyleDecl("local", "base", "--old", "red"),
          createStyleDecl("local", "base", "color", "var(--old)"),
        ]),
        props: new Map(),
        styleSources: new Map(),
        styleSourceSelections: new Map(),
      },
      { oldName: "--old", newName: "--new" }
    );

    expect(mutation.result).toEqual({
      oldName: "--old",
      newName: "--new",
      styleKeys: [
        "local:base:--old:",
        "local:base:--new:",
        "local:base:color:",
      ],
      propIds: [],
    });
    expect(mutation.payload).toEqual([
      {
        namespace: "styles",
        patches: [
          { op: "remove", path: ["local:base:--old:"] },
          {
            op: "add",
            path: ["local:base:--new:"],
            value: createStyleDecl("local", "base", "--new", "red"),
          },
          {
            op: "replace",
            path: ["local:base:color:"],
            value: createStyleDecl("local", "base", "color", "var(--new)"),
          },
        ],
      },
    ]);
  });

  test("renames Global Root keyframes and all project animation references", () => {
    const rootSource = local("root-local");
    const childSource = local("child-local");
    const unattachedToken = token("unattached-token", "Motion");
    const styleSources = sources([rootSource, childSource, unattachedToken]);
    const styleSourceSelections = new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: [rootSource.id] },
      ],
      ["child", { instanceId: "child", values: [childSource.id] }],
    ]);
    const styles = createStyleDeclMap([
      createStyleDecl("root-local", "desktop", "@keyframes fade-in", {
        type: "keyframes",
        value: [{ offset: 0, styles: {} }],
      }),
      createStyleDecl("root-local", "mobile", "@keyframes fade-in", {
        type: "keyframes",
        value: [{ offset: 1, styles: {} }],
      }),
      createStyleDecl("child-local", "desktop", "animationName", "fade-in"),
      createStyleDecl("unattached-token", "mobile", "animationName", "fade-in"),
    ]);

    const mutation = renameGlobalKeyframes(
      {
        styles,
        styleSources,
        styleSourceSelections,
        breakpoints: runtimeBreakpoints,
      },
      { oldName: "fade-in", newName: "fade-up" }
    );

    expect(mutation.result).toMatchObject({
      oldName: "fade-in",
      newName: "fade-up",
      referenceCount: 2,
      styleKeys: expect.arrayContaining([
        "root-local:desktop:@keyframes fade-in:",
        "root-local:desktop:@keyframes fade-up:",
        "root-local:mobile:@keyframes fade-in:",
        "root-local:mobile:@keyframes fade-up:",
        "child-local:desktop:animationName:",
        "unattached-token:mobile:animationName:",
      ]),
    });
    expect(mutation.payload).toHaveLength(1);
    expect(mutation.payload[0]).toMatchObject({
      namespace: "styles",
      patches: expect.arrayContaining([
        {
          op: "replace",
          path: ["child-local:desktop:animationName:"],
          value: createStyleDecl(
            "child-local",
            "desktop",
            "animationName",
            "fade-up"
          ),
        },
        {
          op: "replace",
          path: ["unattached-token:mobile:animationName:"],
          value: createStyleDecl(
            "unattached-token",
            "mobile",
            "animationName",
            "fade-up"
          ),
        },
      ]),
    });
  });

  test("requires force to delete referenced Global Root keyframes", () => {
    const rootSource = local("root-local");
    const childSource = local("child-local");
    const styleSources = sources([rootSource, childSource]);
    const styleSourceSelections = new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: [rootSource.id] },
      ],
    ]);
    const styles = createStyleDeclMap([
      createStyleDecl("root-local", "desktop", "@keyframes fade-in", {
        type: "keyframes",
        value: [{ offset: 0, styles: {} }],
      }),
      createStyleDecl("child-local", "desktop", "animationName", "fade-in"),
    ]);
    const state = {
      styles,
      styleSources,
      styleSourceSelections,
      breakpoints: runtimeBreakpoints,
    };

    expect(() => deleteGlobalKeyframes(state, { names: ["fade-in"] })).toThrow(
      "Global keyframes are still referenced by 1 animation styles. Set force to true to delete them."
    );
    const mutation = deleteGlobalKeyframes(state, {
      names: ["fade-in"],
      force: true,
    });
    expect(mutation.result).toEqual({
      names: ["fade-in"],
      styleKeys: ["root-local:desktop:@keyframes fade-in:"],
      references: [{ name: "fade-in", count: 1 }],
    });
    expect(mutation.payload).toEqual([
      {
        namespace: "styles",
        patches: [
          {
            op: "remove",
            path: ["root-local:desktop:@keyframes fade-in:"],
          },
        ],
      },
    ]);
    expect(() => deleteGlobalKeyframes(state, { names: ["missing"] })).toThrow(
      "No Global Root @keyframes named “missing” were found."
    );
  });

  test("rejects renaming keyframes when a locked token references them", () => {
    const rootSource = local("root-local");
    const lockedToken = token("locked-token", "Motion", { locked: true });
    const styleSources = sources([rootSource, lockedToken]);
    const styleSourceSelections = new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: [rootSource.id] },
      ],
    ]);
    const styles = createStyleDeclMap([
      createStyleDecl("root-local", "desktop", "@keyframes fade-in", {
        type: "keyframes",
        value: [{ offset: 0, styles: {} }],
      }),
      createStyleDecl("locked-token", "desktop", "animationName", "fade-in"),
    ]);

    expect(() =>
      renameGlobalKeyframes(
        {
          styles,
          styleSources,
          styleSourceSelections,
          breakpoints: runtimeBreakpoints,
        },
        { oldName: "fade-in", newName: "fade-up" }
      )
    ).toThrow("Cannot rename keyframes referenced by a locked style source.");
  });

  test("validates only the new Global Root keyframe name", () => {
    const rootSource = local("root-local");
    const styleSources = sources([rootSource]);
    const styleSourceSelections = new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: [rootSource.id] },
      ],
    ]);
    const styles = createStyleDeclMap([
      createStyleDecl(
        "root-local",
        "desktop",
        "@keyframes invalid name" as StyleProperty,
        { type: "keyframes", value: [{ offset: 0, styles: {} }] }
      ),
    ]);
    const state = {
      styles,
      styleSources,
      styleSourceSelections,
      breakpoints: runtimeBreakpoints,
    };

    expect(() =>
      renameGlobalKeyframes(state, {
        oldName: "invalid name",
        newName: "still invalid",
      })
    ).toThrow(
      "Use a CSS identifier, such as `fade-in`. Spaces and reserved names such as `none`, `default`, and `inherit` aren’t allowed."
    );
    expect(
      renameGlobalKeyframes(state, {
        oldName: "invalid name",
        newName: "valid-name",
      }).result
    ).toMatchObject({ oldName: "invalid name", newName: "valid-name" });
  });

  test("expands ordinary animation shorthand references and preserves unexpandable var shorthands on rename", () => {
    const rootSource = local("root-local");
    const childSource = local("child-local");
    const varSource = local("var-local");
    const styleSources = sources([rootSource, childSource, varSource]);
    const styleSourceSelections = new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: [rootSource.id] },
      ],
      ["child", { instanceId: "child", values: [childSource.id] }],
      ["var-child", { instanceId: "var-child", values: [varSource.id] }],
    ]);
    const styles = createStyleDeclMap([
      createStyleDecl("root-local", "desktop", "@keyframes fade-in", {
        type: "keyframes",
        value: [{ offset: 0, styles: {} }],
      }),
      createStyleDecl(
        "child-local",
        "desktop",
        "animation" as StyleProperty,
        "fade-in 300ms ease"
      ),
      createStyleDecl(
        "var-local",
        "desktop",
        "animation" as StyleProperty,
        "fade-in var(--duration)"
      ),
    ]);

    const mutation = renameGlobalKeyframes(
      {
        styles,
        styleSources,
        styleSourceSelections,
        breakpoints: runtimeBreakpoints,
      },
      { oldName: "fade-in", newName: "fade-up" }
    );

    const nextStyles = applyBuilderPatchTransactions({ styles }, [
      { id: "rename", payload: mutation.payload },
    ]).state.styles;

    expect(nextStyles?.has("child-local:desktop:animation:")).toBe(false);
    expect(
      nextStyles?.get("child-local:desktop:animationName:")?.value
    ).toEqual({ type: "unparsed", value: "fade-up" });
    expect(
      nextStyles?.get("child-local:desktop:animationDuration:")?.value
    ).toEqual({ type: "unit", value: 300, unit: "ms" });
    expect(
      nextStyles?.get("child-local:desktop:animationTimingFunction:")?.value
    ).toEqual({ type: "keyword", value: "ease" });

    expect(nextStyles?.get("var-local:desktop:animation:")?.value).toEqual({
      type: "unparsed",
      value: "fade-up var(--duration)",
    });
  });

  test("renaming a shorthand preserves explicit longhands at the same breakpoint", () => {
    const styles = createStyleDeclMap([
      createStyleDecl("root", "desktop", "@keyframes fade", {
        type: "keyframes",
        value: [{ offset: 0, styles: {} }],
      }),
      createStyleDecl(
        "child",
        "desktop",
        "animation" as StyleProperty,
        "fade 300ms ease"
      ),
      createStyleDecl("child", "desktop", "animationDuration", {
        type: "unit",
        value: 2,
        unit: "s",
      }),
      createStyleDecl("child", "desktop", "animationName", "other"),
    ]);
    const mutation = renameGlobalKeyframes(
      {
        styles,
        styleSources: sources([local("root"), local("child")]),
        styleSourceSelections: new Map([
          [
            ROOT_INSTANCE_ID,
            { instanceId: ROOT_INSTANCE_ID, values: ["root"] },
          ],
        ]),
        breakpoints: runtimeBreakpoints,
      },
      { oldName: "fade", newName: "pop" }
    );
    const next = applyBuilderPatchTransactions({ styles }, [
      { id: "rename", payload: mutation.payload },
    ]).state.styles;
    for (const key of [
      "child:desktop:animationDuration:",
      "child:desktop:animationName:",
    ]) {
      expect(next?.get(key)).toEqual(styles.get(key));
    }
    expect(next?.get("child:desktop:animation:")?.value).toEqual({
      type: "unparsed",
      value: "pop 300ms ease",
    });
  });

  test("preserves hidden animation shorthand values and hidden flags on rename", () => {
    const rootSource = local("root-local");
    const unparsedSource = local("unparsed-local");
    const varSource = local("var-local");
    const layersSource = local("layers-local");
    const styleSources = sources([
      rootSource,
      unparsedSource,
      varSource,
      layersSource,
    ]);
    const styleSourceSelections = new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: [rootSource.id] },
      ],
    ]);
    const styles = createStyleDeclMap([
      createStyleDecl("root-local", "desktop", "@keyframes fade-in", {
        type: "keyframes",
        value: [{ offset: 0, styles: {} }],
      }),
      createStyleDecl(
        "unparsed-local",
        "desktop",
        "animation" as StyleProperty,
        {
          type: "unparsed",
          value: "fade-in 300ms ease",
          hidden: true,
        }
      ),
      createStyleDecl("var-local", "desktop", "animation" as StyleProperty, {
        type: "var",
        value: "anim",
        fallback: { type: "unparsed", value: "fade-in 300ms ease" },
        hidden: true,
      }),
      createStyleDecl("layers-local", "desktop", "animation" as StyleProperty, {
        type: "layers",
        value: [
          { type: "unparsed", value: "fade-in 300ms ease", hidden: true },
          { type: "unparsed", value: "slide-up 200ms" },
        ],
      }),
    ]);

    const mutation = renameGlobalKeyframes(
      {
        styles,
        styleSources,
        styleSourceSelections,
        breakpoints: runtimeBreakpoints,
      },
      { oldName: "fade-in", newName: "fade-up" }
    );

    const nextStyles = applyBuilderPatchTransactions({ styles }, [
      { id: "rename-hidden", payload: mutation.payload },
    ]).state.styles;

    expect(nextStyles?.get("unparsed-local:desktop:animation:")?.value).toEqual(
      {
        type: "unparsed",
        value: "fade-up 300ms ease",
        hidden: true,
      }
    );
    expect(nextStyles?.has("unparsed-local:desktop:animationName:")).toBe(
      false
    );
    expect(nextStyles?.get("var-local:desktop:animation:")?.value).toEqual({
      type: "var",
      value: "anim",
      fallback: { type: "unparsed", value: "fade-up 300ms ease" },
      hidden: true,
    });
    expect(nextStyles?.get("layers-local:desktop:animation:")?.value).toEqual({
      type: "layers",
      value: [
        { type: "unparsed", value: "fade-up 300ms ease", hidden: true },
        { type: "unparsed", value: "slide-up 200ms" },
      ],
    });
  });
});

describe("serializeDesignTokens", () => {
  test("filters, sorts, summarizes styles, and counts usage when requested", () => {
    expect(
      serializeDesignTokens({
        styleSources: sources([
          token("secondary", "Secondary"),
          token("primary", "Primary"),
          local("local"),
        ]),
        styles: createStyleDeclMap([
          createStyleDecl("primary", "base", "color", {
            type: "keyword",
            value: "red",
          }),
          createStyleDecl("secondary", "base", "marginTop", {
            type: "unit",
            value: 10,
            unit: "px",
          }),
        ]),
        styleSourceSelections: [
          { instanceId: "box-1", values: ["primary", "local"] },
          { instanceId: "box-2", values: ["primary"] },
          { instanceId: "box-3", values: ["secondary"] },
        ],
        filter: "Primary",
        withUsage: true,
      })
    ).toEqual({
      detail: "compact",
      filters: { filter: "Primary", withUsage: true },
      nextCursor: null,
      returnedCount: 1,
      total: 1,
      tokens: [
        {
          id: "primary",
          name: "Primary",
          declarationCount: 1,
          usageCount: 2,
        },
      ],
    });

    expect(
      serializeDesignTokens({
        styleSources: sources([
          token("secondary", "Secondary"),
          token("primary", "Primary"),
        ]),
        styles: [],
        styleSourceSelections: [
          { instanceId: "box-1", values: ["primary"] },
          { instanceId: "box-2", values: ["secondary"] },
          { instanceId: "box-3", values: ["secondary"] },
        ],
        sort: "usage",
      }).tokens.map((item) => item.id)
    ).toEqual(["secondary", "primary"]);
  });

  test("includes full token styles only in verbose output", () => {
    const tokenValue = {
      type: "unparsed" as const,
      value: `linear-gradient(${"red 0 1px, blue 1px 2px, ".repeat(80)}red)`,
    };
    const compact = serializeDesignTokens({
      styleSources: sources([token("primary", "Primary")]),
      styles: createStyleDeclMap([
        createStyleDecl("primary", "base", "backgroundImage", tokenValue),
      ]),
      styleSourceSelections: [],
    });
    const verbose = serializeDesignTokens({
      styleSources: sources([token("primary", "Primary")]),
      styles: createStyleDeclMap([
        createStyleDecl("primary", "base", "backgroundImage", tokenValue),
      ]),
      styleSourceSelections: [],
      verbose: true,
    });
    expect(verbose).toEqual({
      detail: "verbose",
      filters: {},
      nextCursor: null,
      returnedCount: 1,
      total: 1,
      tokens: [
        {
          id: "primary",
          name: "Primary",
          declarationCount: 1,
          styles: { backgroundImage: tokenValue },
          usageCount: 0,
        },
      ],
    });
    expect(verbose.tokens[0]).toMatchObject(compact.tokens[0] ?? {});
    expect(JSON.stringify(compact).length).toBeLessThan(
      JSON.stringify(verbose).length * 0.5
    );
  });

  test("includes usage by default and allows omitting it", () => {
    const input = {
      styleSources: sources([token("primary", "Primary")]),
      styles: [],
      styleSourceSelections: [{ instanceId: "box-1", values: ["primary"] }],
    };
    expect(serializeDesignTokens(input).tokens[0]?.usageCount).toBe(1);
    expect(
      serializeDesignTokens({ ...input, withUsage: false }).tokens[0]
        ?.usageCount
    ).toBeUndefined();
  });
});

test("lists global Tag styles separately from design tokens", () => {
  const divId = getTagStyleId("div");
  const buttonId = getTagStyleId("button");
  const declaration: StyleDecl = {
    styleSourceId: divId,
    breakpointId: "base",
    property: "color",
    state: ":hover",
    value: { type: "keyword", value: "red" },
  };
  const state = {
    styleSources: new Map<string, StyleSource>([
      [divId, { type: "tag", id: divId, tag: "div" }],
      [buttonId, { type: "tag", id: buttonId, tag: "button" }],
      ["token", { type: "token", id: "token", name: "Primary" }],
    ]),
    styles: new Map([[getStyleDeclKey(declaration), declaration]]),
  };
  expect(listTagStyles(state).tagStyles).toEqual([
    { id: buttonId, tag: "button", declarationCount: 0 },
    { id: divId, tag: "div", declarationCount: 1 },
  ]);
  expect(listTagStyles(state, { tag: "div", verbose: true }).tagStyles).toEqual(
    [
      {
        id: divId,
        tag: "div",
        declarationCount: 1,
        declarations: [
          {
            property: "color",
            value: { type: "keyword", value: "red" },
            breakpoint: "base",
            state: ":hover",
          },
        ],
      },
    ]
  );
});

test("expands style values without changing pagination or filters", () => {
  const largeValue = {
    type: "unparsed" as const,
    value: `linear-gradient(${"red 0 1px, blue 1px 2px, ".repeat(80)}red)`,
  };
  const largeStyle = { ...displayStyle, value: largeValue };
  const styleState = {
    pages: undefined,
    instances: undefined,
    styles: new Map([[displayStyleKey, largeStyle]]),
    styleSources: new Map([[localStyleSource.id, localStyleSource]]),
    styleSourceSelections: new Map([
      ["box", { instanceId: "box", values: [localStyleSource.id] }],
    ]),
  };
  const compact = getStyleDeclarations(styleState, { limit: 1 });
  const verbose = getStyleDeclarations(styleState, {
    limit: 1,
    verbose: true,
  });

  expect(compact).toMatchObject({
    detail: "compact",
    returnedCount: 1,
    declarations: [{ property: "display", valueType: "unparsed" }],
  });
  expect(compact.declarations[0]).not.toHaveProperty("value");
  expect(verbose).toMatchObject({
    detail: "verbose",
    total: compact.total,
    returnedCount: compact.returnedCount,
    nextCursor: compact.nextCursor,
    declarations: [
      expect.objectContaining({
        ...compact.declarations[0],
        value: largeValue,
      }),
    ],
  });
  expect(JSON.stringify(compact).length).toBeLessThan(
    JSON.stringify(verbose).length * 0.5
  );
});

describe("getLocalStyleSourceId", () => {
  test("returns local style source id from selection", () => {
    const styleSources = sources([
      { id: "token", type: "token", name: "Token" },
      local("local"),
    ]);

    expect(
      getLocalStyleSourceId({
        styleSources,
        styleSourceSelection: {
          instanceId: "instance",
          values: ["token", "local"],
        },
      })
    ).toBe("local");
  });

  test("returns undefined when selection has no local source", () => {
    const styleSources = sources([
      { id: "token", type: "token", name: "Token" },
    ]);

    expect(
      getLocalStyleSourceId({
        styleSources,
        styleSourceSelection: {
          instanceId: "instance",
          values: ["token"],
        },
      })
    ).toBeUndefined();
  });

  test("returns the last local style source id in cascade order when multiple locals exist", () => {
    const styleSources = sources([local("local-1"), local("local-2")]);

    expect(
      getLocalStyleSourceId({
        styleSources,
        styleSourceSelection: {
          instanceId: ROOT_INSTANCE_ID,
          values: ["local-1", "local-2"],
        },
      })
    ).toBe("local-2");
  });
});

describe("style declaration helpers", () => {
  test("parse style and design token inputs used by the API", () => {
    expect(
      styleUpdateInput.parse({
        instanceId: "box",
        property: "color",
        value: { type: "keyword", value: "red" },
        createLocalIfMissing: true,
      })
    ).toEqual({
      instanceId: "box",
      property: "color",
      value: { type: "keyword", value: "red" },
      createLocalIfMissing: true,
    });

    expect(
      styleDeleteInput.parse({ instanceId: "box", property: "color" })
    ).toEqual({
      instanceId: "box",
      property: "color",
    });

    expect(
      styleReplaceInput.parse({
        property: "color",
        fromValue: { type: "keyword", value: "red" },
        toValue: { type: "keyword", value: "blue" },
        pagePath: "/about",
      })
    ).toEqual({
      property: "color",
      fromValue: { type: "keyword", value: "red" },
      toValue: { type: "keyword", value: "blue" },
      pagePath: "/about",
    });

    expect(
      designTokenCreateInput.parse({
        name: "Primary",
        styles: { color: { type: "keyword", value: "red" } },
        declarations: [
          {
            property: "fontSize",
            value: { type: "unit", value: 16, unit: "px" },
          },
        ],
      })
    ).toEqual({
      name: "Primary",
      styles: { color: { type: "keyword", value: "red" } },
      declarations: [
        {
          property: "fontSize",
          value: { type: "unit", value: 16, unit: "px" },
        },
      ],
    });

    const invalidStyleUpdate = styleUpdateDeclarationsInput.safeParse({
      updates: [
        {
          instanceId: "box",
          property: "color",
          value: "red",
        },
      ],
    });
    expect(invalidStyleUpdate.success).toBe(false);
    if (invalidStyleUpdate.success) {
      throw new Error("Expected the primitive style value to be rejected");
    }
    expect(
      getZodValidationIssues(
        invalidStyleUpdate.error,
        getInputSchemaMetadata(styleUpdateDeclarationsInput).inputJsonSchema
      )
    ).toEqual([
      expect.objectContaining({
        code: "invalid_type",
        path: ["updates", "0", "value"],
        message: "Invalid input: expected object, received string",
        example: { type: "keyword", value: "red" },
      }),
    ]);
    expect(
      styleUpdateInput.safeParse({
        instanceId: "box",
        property: "color",
        value: "red",
      }).success
    ).toBe(false);
    expect(
      designTokenCreateInput.safeParse({
        name: "Primary",
        styles: { color: "red" },
      }).success
    ).toBe(true);
    expect(
      designTokenCreateInput.safeParse({
        name: "Primary",
        styles: { color: { type: "unsupported", value: "red" } },
      }).success
    ).toBe(false);

    expect(
      getInputSchemaMetadata(styleUpdateInput).inputJsonSchema.properties?.value
    ).toMatchObject({
      examples: [{ type: "keyword", value: "red" }],
      type: "object",
      properties: {
        type: { type: "string" },
      },
      required: ["type"],
    });
  });

  test("reject empty design token names", () => {
    expect(() => designTokenCreateInput.parse({ name: "" })).toThrow();
  });

  test("creates token style sources and omits unlocked state", () => {
    expect(createTokenStyleSource({ id: "token", name: "Token" })).toEqual({
      type: "token",
      id: "token",
      name: "Token",
    });
    expect(
      createTokenStyleSource({ id: "token", name: "Token", locked: true })
    ).toEqual({
      type: "token",
      id: "token",
      name: "Token",
      locked: true,
    });
  });

  test("finds design token style sources", () => {
    expect(
      findDesignToken(
        [local("local"), { id: "token", type: "token", name: "Token" }],
        "token"
      )
    ).toEqual({ id: "token", type: "token", name: "Token" });
    expect(findDesignToken([local("local")], "local")).toBeUndefined();
  });

  test("creates style declarations through the sdk schema", () => {
    expect(
      createStyleDeclValue({
        styleSourceId: "local",
        breakpointId: "base",
        property: "color",
        value: { type: "keyword", value: "red" },
      })
    ).toEqual({
      styleSourceId: "local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "red" },
    });
  });

  test("creates a longhand style declaration with base breakpoint default", () => {
    expect(
      createStyleDeclsFromInput({
        styleSourceId: "token",
        property: "color",
        value: { type: "keyword", value: "red" },
        state: ":hover",
      })
    ).toEqual([
      {
        styleSourceId: "token",
        breakpointId: "base",
        property: "color",
        value: { type: "keyword", value: "red" },
        state: ":hover",
      },
    ]);
  });

  test("expands shorthand style input into editable longhands", () => {
    expect(
      createStyleDeclsFromInput({
        styleSourceId: "token",
        property: "inset",
        value: { type: "unparsed", value: "0" },
        breakpoint: "desktop",
        state: ":hover",
        listed: true,
      })
    ).toEqual(
      ["top", "right", "bottom", "left"].map((property) => ({
        styleSourceId: "token",
        breakpointId: "desktop",
        listed: true,
        property,
        value: { type: "unit", value: 0, unit: "number" },
        state: ":hover",
      }))
    );
  });

  test("rejects invalid shorthand values", () => {
    expect(() =>
      createStyleDeclsFromInput({
        styleSourceId: "token",
        property: "inset",
        value: { type: "unparsed", value: "1px /" },
      })
    ).toThrow('Invalid value for shorthand CSS property "inset"');
  });

  test("expands unresolved variable shorthand values", () => {
    expect(
      createStyleDeclsFromInput({
        styleSourceId: "token",
        property: "borderRadius",
        value: { type: "var", value: "radius" },
      })
    ).toEqual(
      [
        "borderTopLeftRadius",
        "borderTopRightRadius",
        "borderBottomRightRadius",
        "borderBottomLeftRadius",
      ].map((property) => ({
        styleSourceId: "token",
        breakpointId: "base",
        property,
        value: { type: "var", value: "radius" },
      }))
    );
  });

  test("keeps unresolved transition variables together for browser parsing", () => {
    const declarations = createStyleDeclsFromInput({
      styleSourceId: "token",
      property: "transition",
      value: {
        type: "unparsed",
        value: "opacity 300ms var(--ease), transform var(--duration) ease",
      },
    });
    expect(declarations).toEqual([
      expect.objectContaining({
        styleSourceId: "token",
        breakpointId: "base",
        property: "transition",
        value: {
          type: "unparsed",
          value: "opacity 300ms var(--ease),transform var(--duration) ease",
        },
      }),
    ]);

    const sheet = createRegularStyleSheet();
    const rule = sheet.addNestingRule(".box");
    for (const declaration of declarations) {
      rule.setDeclaration({
        breakpoint: declaration.breakpointId,
        selector: "",
        property: declaration.property,
        value: declaration.value,
      });
    }
    expect(rule.toString({ breakpoint: "base" })).toContain(
      "transition: opacity 300ms var(--ease),transform var(--duration) ease"
    );
  });

  test("keeps unresolved animation variables together for browser parsing", () => {
    const declarations = createStyleDeclsFromInput({
      styleSourceId: "token",
      property: "animation",
      value: {
        type: "unparsed",
        value: "pendulum var(--time-1) ease-in-out infinite",
      },
    });
    expect(declarations).toEqual([
      expect.objectContaining({
        styleSourceId: "token",
        breakpointId: "base",
        property: "animation",
        value: {
          type: "unparsed",
          value: "pendulum var(--time-1) ease-in-out infinite",
        },
      }),
    ]);

    const sheet = createRegularStyleSheet();
    const rule = sheet.addNestingRule(".box");
    for (const declaration of declarations) {
      rule.setDeclaration({
        breakpoint: declaration.breakpointId,
        selector: "",
        property: declaration.property,
        value: declaration.value,
      });
    }
    expect(rule.toString({ breakpoint: "base" })).toContain(
      "animation: pendulum var(--time-1) ease-in-out infinite"
    );
  });

  test("normalizes stop property names inside keyframes declarations to canonical hyphenated CSS properties", () => {
    const declarations = createStyleDeclsFromInput({
      styleSourceId: "root-local",
      property: "@keyframes pendulum",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: {
              backgroundColor: { type: "keyword", value: "red" },
              "animation-timing-function": {
                type: "keyword",
                value: "ease-in-out",
              },
              "--phase": { type: "unit", value: 0, unit: "number" },
            },
          },
        ],
      },
    });
    expect(declarations).toEqual([
      {
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes pendulum",
        value: {
          type: "keyframes",
          value: [
            {
              offset: 0,
              styles: {
                "background-color": { type: "keyword", value: "red" },
                "animation-timing-function": {
                  type: "keyword",
                  value: "ease-in-out",
                },
                "--phase": { type: "unit", value: 0, unit: "number" },
              },
            },
          ],
        },
      },
    ]);
  });

  test("creates style declaration keys from user input with base breakpoint default", () => {
    expect(
      getStyleDeclKeyFromInput({
        styleSourceId: "token",
        property: "color",
        state: ":hover",
      })
    ).toBe("token:base:color::hover");
  });

  test("sets and deletes style declarations through shared mutable helpers", () => {
    const styles = new Map();

    const { styleDecl, styleKey } = setStyleDeclMutable({
      styles,
      styleSourceId: "local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "red" },
      listed: true,
    });

    expect(styleKey).toBe("local:base:color:");
    expect(styles.get(styleKey)).toEqual(styleDecl);
    expect(
      deleteStyleDeclMutable({
        styles,
        styleSourceId: "local",
        breakpointId: "base",
        property: "color",
      })
    ).toBe(true);
    expect(styles.has(styleKey)).toBe(false);
  });

  test("preserves camelCase @keyframes property in createStyleDeclsFromInput", () => {
    expect(
      createStyleDeclsFromInput({
        styleSourceId: "root-local",
        property: "@keyframes fadeIn",
        value: {
          type: "keyframes",
          value: [
            {
              offset: 0,
              styles: {
                backgroundColor: { type: "keyword", value: "red" },
                "--accentColor": { type: "keyword", value: "blue" },
              },
            },
          ],
        },
      })
    ).toEqual([
      {
        styleSourceId: "root-local",
        breakpointId: "base",
        property: "@keyframes fadeIn",
        value: {
          type: "keyframes",
          value: [
            {
              offset: 0,
              styles: {
                "background-color": { type: "keyword", value: "red" },
                "--accentColor": { type: "keyword", value: "blue" },
              },
            },
          ],
        },
      },
    ]);
  });

  test("creates design token style inputs from styles map and declarations", () => {
    expect(
      createDesignTokenStyleInputs({
        styles: {
          color: { type: "keyword", value: "red" },
          "--brandColor": "blue",
        },
        declarations: [
          {
            property: "fontSize",
            value: { type: "unit", value: 16, unit: "px" },
            breakpoint: "desktop",
          },
        ],
      })
    ).toEqual([
      { property: "color", value: { type: "keyword", value: "red" } },
      { property: "--brandColor", value: { type: "unparsed", value: "blue" } },
      {
        property: "fontSize",
        value: { type: "unit", value: 16, unit: "px" },
        breakpoint: "desktop",
      },
    ]);

    expect(() =>
      createDesignTokenStyleInputs({
        styles: {
          "@keyframes fadeIn": "0% { opacity: 0 }",
        },
      })
    ).toThrow("Global keyframes can only be defined on Global Root");

    expect(() =>
      createDesignTokenStyleInputs({
        declarations: [
          {
            property: "@keyframes fadeIn",
            value: { type: "keyframes", value: [] },
          },
        ],
      })
    ).toThrow("Global keyframes can only be defined on Global Root");

    expect(() =>
      createDesignTokenStyleInputs({
        styles: {
          color: { type: "keyframes", value: [] },
        },
      })
    ).toThrow("Keyframes style value requires a @keyframes property");
  });

  test("updates style declarations through the sdk schema", () => {
    const declaration = createStyleDeclValue({
      styleSourceId: "local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "red" },
    });

    expect(
      updateStyleDecl(declaration, {
        value: { type: "keyword", value: "blue" },
      })
    ).toEqual({
      styleSourceId: "local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "blue" },
    });
  });
});

describe("createStyleSourceSelectionAddPatch", () => {
  const styleSources = sources([
    { id: "token", type: "token", name: "Token" },
    local("local"),
  ]);

  test("creates a style source selection when instance has none", () => {
    expect(
      createStyleSourceSelectionAddPatch({
        styleSourceSelection: undefined,
        styleSources,
        instanceId: "instance",
        styleSourceId: "token",
      })
    ).toEqual({
      op: "add",
      path: ["instance"],
      value: { instanceId: "instance", values: ["token"] },
    });
  });

  test("inserts before local style source by default", () => {
    expect(
      createStyleSourceSelectionAddPatch({
        styleSourceSelection: {
          instanceId: "instance",
          values: ["local"],
        },
        styleSources,
        instanceId: "instance",
        styleSourceId: "token",
      })
    ).toEqual({
      op: "add",
      path: ["instance", "values", 0],
      value: "token",
    });
  });

  test("does not create a patch when source is already selected", () => {
    expect(
      createStyleSourceSelectionAddPatch({
        styleSourceSelection: {
          instanceId: "instance",
          values: ["token"],
        },
        styleSources,
        instanceId: "instance",
        styleSourceId: "token",
      })
    ).toBeUndefined();
  });
});

describe("createStyleSourceSelectionAttachPayload", () => {
  const styleSources = sources([
    { id: "token", type: "token", name: "Token" },
    local("local"),
  ]);

  test("creates a selection payload for attached style sources", () => {
    expect(
      createStyleSourceSelectionAttachPayload({
        instanceIds: ["instance-a", "instance-b"],
        styleSourceSelections: [
          { instanceId: "instance-b", values: ["local"] },
        ],
        styleSources,
        styleSourceId: "token",
      })
    ).toEqual([
      {
        namespace: "styleSourceSelections",
        patches: [
          {
            op: "add",
            path: ["instance-a"],
            value: { instanceId: "instance-a", values: ["token"] },
          },
          {
            op: "add",
            path: ["instance-b", "values", 0],
            value: "token",
          },
        ],
      },
    ]);
  });

  test("returns empty payload when style source is already attached", () => {
    expect(
      createStyleSourceSelectionAttachPayload({
        instanceIds: ["instance"],
        styleSourceSelections: [{ instanceId: "instance", values: ["token"] }],
        styleSources,
        styleSourceId: "token",
      })
    ).toEqual([]);
  });
});

describe("createStyleSourceSelectionRemovePlan", () => {
  test("finds the selected style source index", () => {
    expect(
      createStyleSourceSelectionRemovePlan({
        styleSourceSelection: {
          instanceId: "instance",
          values: ["token-a", "token-b"],
        },
        styleSourceId: "token-b",
      })
    ).toEqual({ type: "remove", index: 1 });
  });

  test("reports missing selection", () => {
    expect(
      createStyleSourceSelectionRemovePlan({
        styleSourceSelection: undefined,
        styleSourceId: "token",
      })
    ).toEqual({ type: "missing" });
  });
});

describe("createStyleSourceSelectionRemovePatch", () => {
  test("creates a remove patch for selected style source", () => {
    expect(
      createStyleSourceSelectionRemovePatch({
        styleSourceSelection: {
          instanceId: "instance",
          values: ["token-a", "token-b"],
        },
        instanceId: "instance",
        styleSourceId: "token-b",
      })
    ).toEqual({
      op: "remove",
      path: ["instance", "values", 1],
    });
  });

  test("does not create a patch when source is not selected", () => {
    expect(
      createStyleSourceSelectionRemovePatch({
        styleSourceSelection: {
          instanceId: "instance",
          values: ["token-a"],
        },
        instanceId: "instance",
        styleSourceId: "token-b",
      })
    ).toBeUndefined();
  });
});

describe("createStyleSourceSelectionDetachPayload", () => {
  test("creates a selection payload for detached style sources", () => {
    expect(
      createStyleSourceSelectionDetachPayload({
        instanceIds: ["instance"],
        styleSourceSelections: [
          { instanceId: "instance", values: ["token-a", "token-b"] },
        ],
        styleSourceId: "token-b",
      })
    ).toEqual([
      {
        namespace: "styleSourceSelections",
        patches: [
          {
            op: "remove",
            path: ["instance", "values", 1],
          },
        ],
      },
    ]);
  });

  test("returns empty payload when style source is not attached", () => {
    expect(
      createStyleSourceSelectionDetachPayload({
        instanceIds: ["instance"],
        styleSourceSelections: [{ instanceId: "instance", values: ["token"] }],
        styleSourceId: "missing",
      })
    ).toEqual([]);
  });
});

describe("removeStyleSourceFromInstanceMutable", () => {
  test("removes selected style source", () => {
    const styleSourceSelections: StyleSourceSelections = new Map([
      ["instance", { instanceId: "instance", values: ["token-a", "token-b"] }],
    ]);

    removeStyleSourceFromInstanceMutable({
      styleSourceSelections,
      instanceId: "instance",
      styleSourceId: "token-a",
    });

    expect(styleSourceSelections.get("instance")?.values).toEqual(["token-b"]);
  });
});

describe("createDesignTokenExtractionPayload", () => {
  test("extracts local styles into a new token and attaches it to instances", () => {
    const { payload, styleKeys } = createDesignTokenExtractionPayload({
      tokenId: "token",
      tokenName: "Primary",
      instanceIds: ["box"],
      styleSources: sources([
        local("local"),
        { id: "existing-token", type: "token", name: "Existing" },
      ]),
      styleSourceSelections: [
        {
          instanceId: "box",
          values: ["existing-token", "local"],
        },
      ],
      styles: [
        createStyleDecl("local", "base", "color", {
          type: "keyword",
          value: "red",
        }),
        createStyleDecl("existing-token", "base", "color", {
          type: "keyword",
          value: "blue",
        }),
      ],
    });

    expect(payload).toEqual([
      {
        namespace: "styleSources",
        patches: [
          {
            op: "add",
            path: ["token"],
            value: { type: "token", id: "token", name: "Primary" },
          },
        ],
      },
      {
        namespace: "styles",
        patches: [
          {
            op: "add",
            path: ["token:base:color:"],
            value: createStyleDecl("token", "base", "color", {
              type: "keyword",
              value: "red",
            }),
          },
        ],
      },
      {
        namespace: "styleSourceSelections",
        patches: [
          {
            op: "add",
            path: ["box", "values", 1],
            value: "token",
          },
        ],
      },
    ]);
    expect(styleKeys).toEqual(["token:base:color:"]);
  });

  test("removes extracted local properties when requested", () => {
    const { payload, styleKeys } = createDesignTokenExtractionPayload({
      tokenId: "token",
      tokenName: "Primary",
      instanceIds: ["box"],
      styleSources: sources([local("local")]),
      styleSourceSelections: [{ instanceId: "box", values: ["local"] }],
      styles: [
        createStyleDecl("local", "base", "color", {
          type: "keyword",
          value: "red",
        }),
        createStyleDecl("local", "base", "fontSize", {
          type: "unit",
          value: 16,
          unit: "px",
        }),
      ],
      removeLocalProps: ["color"],
    });

    expect(payload[1]).toEqual({
      namespace: "styles",
      patches: [
        {
          op: "add",
          path: ["token:base:color:"],
          value: createStyleDecl("token", "base", "color", {
            type: "keyword",
            value: "red",
          }),
        },
        {
          op: "remove",
          path: ["local:base:color:"],
        },
      ],
    });
    expect(styleKeys).toEqual(["token:base:color:"]);
  });

  test("dedupes token declarations extracted from multiple local sources", () => {
    const { payload, styleKeys } = createDesignTokenExtractionPayload({
      tokenId: "token",
      tokenName: "Primary",
      instanceIds: ["box-a", "box-b"],
      styleSources: sources([
        { id: "local-a", type: "local" },
        { id: "local-b", type: "local" },
      ]),
      styleSourceSelections: [
        { instanceId: "box-a", values: ["local-a"] },
        { instanceId: "box-b", values: ["local-b"] },
      ],
      styles: [
        createStyleDecl("local-a", "base", "color", {
          type: "keyword",
          value: "red",
        }),
        createStyleDecl("local-b", "base", "color", {
          type: "keyword",
          value: "red",
        }),
      ],
    });

    expect(payload[1]).toEqual({
      namespace: "styles",
      patches: [
        {
          op: "add",
          path: ["token:base:color:"],
          value: createStyleDecl("token", "base", "color", {
            type: "keyword",
            value: "red",
          }),
        },
      ],
    });
    expect(styleKeys).toEqual(["token:base:color:"]);
  });

  test("omits empty styles and selection namespaces", () => {
    const { payload, styleKeys } = createDesignTokenExtractionPayload({
      tokenId: "token",
      tokenName: "Primary",
      instanceIds: [],
      styleSources: sources([]),
      styleSourceSelections: [],
      styles: [],
    });

    expect(payload).toEqual([
      {
        namespace: "styleSources",
        patches: [
          {
            op: "add",
            path: ["token"],
            value: { type: "token", id: "token", name: "Primary" },
          },
        ],
      },
    ]);
    expect(styleKeys).toEqual([]);
  });
});

describe("createStyleDeclarationUpdatePayload", () => {
  test("normalizes CSS property names before creating style keys", () => {
    const { payload, styleKeys } = createStyleDeclarationUpdatePayload({
      styleSources: sources([local("local")]),
      styleSourceSelections: [{ instanceId: "box", values: ["local"] }],
      styles: [],
      createId,
      updates: [
        {
          instanceId: "box",
          property: "background-color",
          value: { type: "keyword", value: "black" },
        },
      ],
    });

    expect(payload).toEqual([
      {
        namespace: "styles",
        patches: [
          {
            op: "add",
            path: ["local:base:backgroundColor:"],
            value: createStyleDecl("local", "base", "backgroundColor", {
              type: "keyword",
              value: "black",
            }),
          },
        ],
      },
    ]);
    expect(styleKeys).toEqual(["local:base:backgroundColor:"]);
  });

  test("creates style add patches for local style sources", () => {
    const { payload, styleKeys, missingLocalStyleSourceInstanceIds } =
      createStyleDeclarationUpdatePayload({
        styleSources: sources([local("local")]),
        styleSourceSelections: [{ instanceId: "box", values: ["local"] }],
        styles: [],
        createId,
        updates: [
          {
            instanceId: "box",
            property: "color",
            value: { type: "keyword", value: "red" },
          },
        ],
      });

    expect(payload).toEqual([
      {
        namespace: "styles",
        patches: [
          {
            op: "add",
            path: ["local:base:color:"],
            value: createStyleDecl("local", "base", "color", {
              type: "keyword",
              value: "red",
            }),
          },
        ],
      },
    ]);
    expect(styleKeys).toEqual(["local:base:color:"]);
    expect(missingLocalStyleSourceInstanceIds).toEqual([]);
  });

  test("expands shorthand updates into local longhand patches", () => {
    const { payload, styleKeys } = createStyleDeclarationUpdatePayload({
      styleSources: sources([local("local")]),
      styleSourceSelections: [{ instanceId: "box", values: ["local"] }],
      styles: [],
      createId,
      updates: [
        {
          instanceId: "box",
          property: "inset",
          value: { type: "unparsed", value: "0" },
        },
      ],
    });

    expect(payload[0]?.patches.map((patch) => patch.path[0])).toEqual([
      "local:base:top:",
      "local:base:right:",
      "local:base:bottom:",
      "local:base:left:",
    ]);
    expect(styleKeys).toEqual([
      "local:base:top:",
      "local:base:right:",
      "local:base:bottom:",
      "local:base:left:",
    ]);
  });

  test("reports missing local style source when creation is disabled", () => {
    const result = createStyleDeclarationUpdatePayload({
      styleSources: new Map(),
      styleSourceSelections: [],
      styles: [],
      createId,
      updates: [
        {
          instanceId: "box",
          property: "color",
          value: { type: "keyword", value: "red" },
          createLocalIfMissing: false,
        },
      ],
    });

    expect(result).toEqual({
      payload: [],
      styleKeys: [],
      missingLocalStyleSourceInstanceIds: ["box"],
    });
  });

  test("coalesces repeated style keys within the same batch", () => {
    const { payload, styleKeys } = createStyleDeclarationUpdatePayload({
      styleSources: sources([local("local")]),
      styleSourceSelections: [{ instanceId: "box", values: ["local"] }],
      styles: [],
      createId,
      updates: [
        {
          instanceId: "box",
          property: "color",
          value: { type: "keyword", value: "red" },
        },
        {
          instanceId: "box",
          property: "color",
          value: { type: "keyword", value: "blue" },
        },
      ],
    });

    expect(payload).toEqual([
      {
        namespace: "styles",
        patches: [
          {
            op: "add",
            path: ["local:base:color:"],
            value: createStyleDecl("local", "base", "color", {
              type: "keyword",
              value: "blue",
            }),
          },
        ],
      },
    ]);
    expect(styleKeys).toEqual(["local:base:color:"]);
  });
});

describe("createStyleDeclarationDeletePayload", () => {
  test("normalizes CSS property names before deleting style keys", () => {
    const { payload, styleKeys } = createStyleDeclarationDeletePayload({
      styleSources: sources([local("local")]),
      styleSourceSelections: [{ instanceId: "box", values: ["local"] }],
      styles: [
        createStyleDecl("local", "base", "fontSize", {
          type: "unit",
          value: 16,
          unit: "px",
        }),
      ],
      deletions: [{ instanceId: "box", property: "font-size" }],
    });

    expect(payload).toEqual([
      {
        namespace: "styles",
        patches: [{ op: "remove", path: ["local:base:fontSize:"] }],
      },
    ]);
    expect(styleKeys).toEqual(["local:base:fontSize:"]);
  });

  test("creates remove patches for existing local declarations", () => {
    const { payload, styleKeys } = createStyleDeclarationDeletePayload({
      styleSources: sources([local("local")]),
      styleSourceSelections: [{ instanceId: "box", values: ["local"] }],
      styles: [
        createStyleDecl("local", "base", "color", {
          type: "keyword",
          value: "red",
        }),
      ],
      deletions: [{ instanceId: "box", property: "color" }],
    });

    expect(payload).toEqual([
      {
        namespace: "styles",
        patches: [{ op: "remove", path: ["local:base:color:"] }],
      },
    ]);
    expect(styleKeys).toEqual(["local:base:color:"]);
  });

  test("skips missing local declarations", () => {
    expect(
      createStyleDeclarationDeletePayload({
        styleSources: new Map(),
        styleSourceSelections: [],
        styles: [],
        deletions: [{ instanceId: "box", property: "color" }],
      })
    ).toEqual({ payload: [], styleKeys: [] });
  });
});

describe("createStyleValueReplacementPayload", () => {
  test("normalizes CSS property names before replacing style values", () => {
    const { payload, styleKeys } = createStyleValueReplacementPayload({
      styleSources: [local("local")],
      styleSourceSelections: [{ instanceId: "box", values: ["local"] }],
      styles: [
        createStyleDecl("local", "base", "fontWeight", {
          type: "keyword",
          value: "400",
        }),
      ],
      property: "font-weight",
      fromValue: { type: "keyword", value: "400" },
      toValue: { type: "keyword", value: "700" },
    });

    expect(payload).toEqual([
      {
        namespace: "styles",
        patches: [
          {
            op: "replace",
            path: ["local:base:fontWeight:"],
            value: createStyleDecl("local", "base", "fontWeight", {
              type: "keyword",
              value: "700",
            }),
          },
        ],
      },
    ]);
    expect(styleKeys).toEqual(["local:base:fontWeight:"]);
  });

  test("replaces matching local style values in scope", () => {
    const { payload, styleKeys } = createStyleValueReplacementPayload({
      styleSources: [
        local("local"),
        { id: "token", type: "token", name: "Token" },
      ],
      styleSourceSelections: [
        { instanceId: "box", values: ["token", "local"] },
        { instanceId: "other", values: ["other-local"] },
      ],
      instanceIds: new Set(["box"]),
      styles: [
        createStyleDecl("local", "base", "color", {
          type: "keyword",
          value: "red",
        }),
        createStyleDecl("token", "base", "color", {
          type: "keyword",
          value: "red",
        }),
      ],
      property: "color",
      fromValue: { type: "keyword", value: "red" },
      toValue: { type: "keyword", value: "blue" },
    });

    expect(payload).toEqual([
      {
        namespace: "styles",
        patches: [
          {
            op: "replace",
            path: ["local:base:color:"],
            value: createStyleDecl("local", "base", "color", {
              type: "keyword",
              value: "blue",
            }),
          },
        ],
      },
    ]);
    expect(styleKeys).toEqual(["local:base:color:"]);
  });
});

describe("design token patch helpers", () => {
  test("creates token and style patches", () => {
    const { payload, tokenIds, errors } = createDesignTokenCreatePayload({
      styleSources: new Map(),
      createId,
      tokens: [
        {
          tokenId: "token",
          name: "Primary",
          styles: { color: { type: "keyword", value: "red" } },
        },
      ],
    });

    expect(errors).toEqual([]);
    expect(tokenIds).toEqual(["token"]);
    expect(payload).toEqual([
      {
        namespace: "styleSources",
        patches: [
          {
            op: "add",
            path: ["token"],
            value: { type: "token", id: "token", name: "Primary" },
          },
        ],
      },
      {
        namespace: "styles",
        patches: [
          {
            op: "add",
            path: ["token:base:color:"],
            value: createStyleDecl("token", "base", "color", {
              type: "keyword",
              value: "red",
            }),
          },
        ],
      },
    ]);
  });

  test("does not emit empty style patch namespace for token without styles", () => {
    const { payload, tokenIds, errors } = createDesignTokenCreatePayload({
      styleSources: new Map(),
      createId,
      tokens: [{ tokenId: "token", name: "Primary" }],
    });

    expect(errors).toEqual([]);
    expect(tokenIds).toEqual(["token"]);
    expect(payload).toEqual([
      {
        namespace: "styleSources",
        patches: [
          {
            op: "add",
            path: ["token"],
            value: { type: "token", id: "token", name: "Primary" },
          },
        ],
      },
    ]);
  });

  test("reports token create conflicts", () => {
    const result = createDesignTokenCreatePayload({
      styleSources: sources([{ id: "token", type: "token", name: "Primary" }]),
      createId,
      tokens: [
        { tokenId: "token", name: "Primary" },
        { tokenId: "next", name: "Primary" },
      ],
    });

    expect(result.errors).toEqual([
      { type: "duplicate-id", tokenId: "token" },
      {
        type: "invalid-name",
        tokenId: "next",
        error: { type: "duplicate", id: "next" },
      },
    ]);
  });

  test("updates token styles with same-batch add then replace", () => {
    const { payload, styleKeys } = createDesignTokenStyleUpdatePayload({
      designTokenId: "token",
      styles: [],
      updates: [
        {
          property: "color",
          value: { type: "keyword", value: "red" },
        },
        {
          property: "color",
          value: { type: "keyword", value: "blue" },
        },
      ],
    });

    expect(payload).toEqual([
      {
        namespace: "styles",
        patches: [
          {
            op: "add",
            path: ["token:base:color:"],
            value: createStyleDecl("token", "base", "color", {
              type: "keyword",
              value: "red",
            }),
          },
          {
            op: "replace",
            path: ["token:base:color:"],
            value: createStyleDecl("token", "base", "color", {
              type: "keyword",
              value: "blue",
            }),
          },
        ],
      },
    ]);
    expect(styleKeys).toEqual(["token:base:color:", "token:base:color:"]);
  });

  test("expands shorthand updates for design tokens", () => {
    const { payload } = createDesignTokenStyleUpdatePayload({
      designTokenId: "token",
      styles: [],
      updates: [
        { property: "gridArea", value: { type: "unparsed", value: "1 / 1" } },
      ],
    });

    expect(payload[0]?.patches.map((patch) => patch.path[0])).toEqual([
      "token:base:gridRowStart:",
      "token:base:gridColumnStart:",
      "token:base:gridRowEnd:",
      "token:base:gridColumnEnd:",
    ]);
  });

  test("returns empty payload when token style updates are empty", () => {
    const { payload, styleKeys } = createDesignTokenStyleUpdatePayload({
      designTokenId: "token",
      styles: [],
      updates: [],
    });

    expect(payload).toEqual([]);
    expect(styleKeys).toEqual([]);
  });

  test("deletes existing token styles", () => {
    const { payload, styleKeys } = createDesignTokenStyleDeletePayload({
      designTokenId: "token",
      styles: [
        createStyleDecl("token", "base", "color", {
          type: "keyword",
          value: "red",
        }),
      ],
      deletions: [{ property: "color" }],
    });

    expect(payload).toEqual([
      {
        namespace: "styles",
        patches: [{ op: "remove", path: ["token:base:color:"] }],
      },
    ]);
    expect(styleKeys).toEqual(["token:base:color:"]);
  });
});

describe("validateStyleSourceName", () => {
  test("validates required and duplicate token names", () => {
    const styleSources = sources([
      { id: "token", type: "token", name: "Token" },
      local("local"),
    ]);

    expect(
      validateStyleSourceName({
        id: "next",
        name: "",
        styleSources,
      })
    ).toEqual({ type: "minlength", id: "next" });
    expect(
      validateStyleSourceName({
        id: "next",
        name: "Token",
        styleSources,
      })
    ).toEqual({ type: "duplicate", id: "next" });
    expect(
      validateStyleSourceName({
        id: "token",
        name: "Token",
        styleSources,
      })
    ).toBeUndefined();
  });
});

describe("getOrCreateLocalStyleSourceIdMutable", () => {
  test("returns existing local style source", () => {
    const styleSources = sources([local("local")]);
    const styleSourceSelections: StyleSourceSelections = new Map([
      ["instance", { instanceId: "instance", values: ["local"] }],
    ]);

    expect(
      getOrCreateLocalStyleSourceIdMutable({
        styleSourceSelections,
        styleSources,
        instanceId: "instance",
        createId: () => "new-local",
      })
    ).toBe("local");
    expect(Array.from(styleSources.values())).toEqual([local("local")]);
  });

  test("creates local style source on existing token selection", () => {
    const styleSources = sources([
      { id: "token", type: "token", name: "Token" },
    ]);
    const styleSourceSelections: StyleSourceSelections = new Map([
      ["instance", { instanceId: "instance", values: ["token"] }],
    ]);

    expect(
      getOrCreateLocalStyleSourceIdMutable({
        styleSourceSelections,
        styleSources,
        instanceId: "instance",
        createId: () => "local",
      })
    ).toBe("local");
    expect(styleSources.get("local")).toEqual(local("local"));
    expect(styleSourceSelections.get("instance")?.values).toEqual([
      "token",
      "local",
    ]);
  });

  test("creates selection when missing", () => {
    const styleSources: StyleSources = new Map();
    const styleSourceSelections: StyleSourceSelections = new Map();

    expect(
      getOrCreateLocalStyleSourceIdMutable({
        styleSourceSelections,
        styleSources,
        instanceId: "instance",
        createId: () => "local",
      })
    ).toBe("local");
    expect(styleSourceSelections.get("instance")).toEqual({
      instanceId: "instance",
      values: ["local"],
    });
  });
});

describe("createLocalStyleSourcePlan", () => {
  test("returns existing local style source", () => {
    const styleSources = sources([local("local")]);

    expect(
      createLocalStyleSourcePlan({
        styleSources,
        styleSourceSelection: { instanceId: "instance", values: ["local"] },
        instanceId: "instance",
      })
    ).toEqual({ styleSourceId: "local" });
  });

  test("creates style source and selection when instance has no selection", () => {
    const styleSources: StyleSources = new Map();

    expect(
      createLocalStyleSourcePlan({
        styleSources,
        styleSourceSelection: undefined,
        instanceId: "instance",
        createId: () => "local",
      })
    ).toEqual({
      styleSourceId: "local",
      styleSource: { type: "local", id: "local" },
      selection: { instanceId: "instance", values: ["local"] },
    });
  });

  test("appends style source to existing selection without local source", () => {
    const styleSources = sources([token("token", "Token")]);

    expect(
      createLocalStyleSourcePlan({
        styleSources,
        styleSourceSelection: { instanceId: "instance", values: ["token"] },
        instanceId: "instance",
        createId: () => "local",
      })
    ).toEqual({
      styleSourceId: "local",
      styleSource: { type: "local", id: "local" },
      selectionValueIndex: 1,
    });
  });
});

describe("getStyleSourceInsertionIndex", () => {
  const styleSources = sources([token("token", "Token"), local("local")]);

  test("inserts before local style source by default", () => {
    expect(
      getStyleSourceInsertionIndex({
        styleSourceIds: ["token", "local"],
        styleSources,
      })
    ).toBe(1);
  });

  test("inserts after local style source when requested", () => {
    expect(
      getStyleSourceInsertionIndex({
        styleSourceIds: ["token", "local"],
        styleSources,
        position: "after-local",
      })
    ).toBe(2);
  });

  test("inserts at end when no local style source exists", () => {
    expect(
      getStyleSourceInsertionIndex({
        styleSourceIds: ["token"],
        styleSources,
      })
    ).toBe(1);
  });
});

describe("addStyleSourceToInstanceMutable", () => {
  test("creates missing selection and adds style source", () => {
    const styleSources = sources([
      { id: "token", type: "token", name: "Token" },
    ]);
    const styleSourceSelections: StyleSourceSelections = new Map();

    addStyleSourceToInstanceMutable({
      styleSourceSelections,
      styleSources,
      instanceId: "instance",
      styleSourceId: "token",
    });

    expect(styleSourceSelections.get("instance")).toEqual({
      instanceId: "instance",
      values: ["token"],
    });
  });

  test("adds token before local style source", () => {
    const styleSources = sources([
      { id: "token", type: "token", name: "Token" },
      local("local"),
    ]);
    const styleSourceSelections: StyleSourceSelections = new Map([
      ["instance", { instanceId: "instance", values: ["local"] }],
    ]);

    addStyleSourceToInstanceMutable({
      styleSourceSelections,
      styleSources,
      instanceId: "instance",
      styleSourceId: "token",
    });

    expect(styleSourceSelections.get("instance")?.values).toEqual([
      "token",
      "local",
    ]);
  });
});

describe("createLocalStyleSourcePatchPlan", () => {
  test("returns existing local style source", () => {
    const styleSources = sources([local("local")]);
    expect(
      createLocalStyleSourcePatchPlan({
        createdLocalSourceIds: new Map(),
        instanceId: "instance",
        styleSources,
        styleSourceSelection: { instanceId: "instance", values: ["local"] },
        shouldCreate: true,
      })
    ).toEqual({ styleSourceId: "local", payload: [] });
  });

  test("creates a missing selection", () => {
    const createdLocalSourceIds = new Map<string, string>();
    const result = createLocalStyleSourcePatchPlan({
      createdLocalSourceIds,
      instanceId: "instance",
      styleSources: new Map(),
      styleSourceSelection: undefined,
      shouldCreate: true,
    });
    const styleSourceId = result?.styleSourceId;

    expect(styleSourceId).toEqual(expect.any(String));
    expect(createdLocalSourceIds).toEqual(
      new Map([["instance", styleSourceId]])
    );
    expect(result).toEqual({
      styleSourceId,
      payload: [
        {
          namespace: "styleSources",
          patches: [
            {
              op: "add",
              path: [styleSourceId],
              value: { type: "local", id: styleSourceId },
            },
          ],
        },
        {
          namespace: "styleSourceSelections",
          patches: [
            {
              op: "add",
              path: ["instance"],
              value: { instanceId: "instance", values: [styleSourceId] },
            },
          ],
        },
      ],
    });
  });

  test("inserts into an existing selection", () => {
    const result = createLocalStyleSourcePatchPlan({
      createdLocalSourceIds: new Map(),
      instanceId: "instance",
      styleSources: new Map(),
      styleSourceSelection: { instanceId: "instance", values: ["token"] },
      shouldCreate: true,
    });

    expect(result?.payload[1]).toEqual({
      namespace: "styleSourceSelections",
      patches: [
        {
          op: "add",
          path: ["instance", "values", 1],
          value: result?.styleSourceId,
        },
      ],
    });
  });

  test("skips missing local style source when creation is disabled", () => {
    expect(
      createLocalStyleSourcePatchPlan({
        createdLocalSourceIds: new Map(),
        instanceId: "instance",
        styleSources: new Map(),
        styleSourceSelection: undefined,
        shouldCreate: false,
      })
    ).toBeUndefined();
  });

  test("prefers created local style source ids", () => {
    expect(
      getLocalStyleSourceIdWithCreated({
        createdLocalSourceIds: new Map([["instance", "created"]]),
        instanceId: "instance",
        styleSources: new Map(),
        styleSourceSelection: undefined,
      })
    ).toBe("created");
  });
});

describe("createStyleSourceSelectionAddPlan", () => {
  test("creates missing selection", () => {
    const styleSources = sources([
      { id: "token", type: "token", name: "Token" },
    ]);

    expect(
      createStyleSourceSelectionAddPlan({
        styleSourceSelection: undefined,
        styleSources,
        instanceId: "instance",
        styleSourceId: "token",
      })
    ).toEqual({
      type: "create",
      selection: { instanceId: "instance", values: ["token"] },
    });
  });

  test("skips existing style source", () => {
    const styleSources = sources([
      { id: "token", type: "token", name: "Token" },
    ]);

    expect(
      createStyleSourceSelectionAddPlan({
        styleSourceSelection: { instanceId: "instance", values: ["token"] },
        styleSources,
        instanceId: "instance",
        styleSourceId: "token",
      })
    ).toEqual({ type: "exists" });
  });

  test("inserts before local source by default", () => {
    const styleSources = sources([
      { id: "token", type: "token", name: "Token" },
      local("local"),
    ]);

    expect(
      createStyleSourceSelectionAddPlan({
        styleSourceSelection: { instanceId: "instance", values: ["local"] },
        styleSources,
        instanceId: "instance",
        styleSourceId: "token",
      })
    ).toEqual({ type: "insert", index: 0 });
  });
});

describe("deleteStyleSourceMutable", () => {
  test("deletes style source from styleSources map", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Primary Color")],
      ["token2", token("token2", "Secondary Color")],
    ]);
    const styleSourceSelections: StyleSourceSelections = new Map();
    const styles: Styles = new Map();

    deleteStyleSourceMutable({
      styleSourceId: "token1",
      styleSources,
      styleSourceSelections,
      styles,
    });

    expect(styleSources.has("token1")).toBe(false);
    expect(styleSources.has("token2")).toBe(true);
  });

  test("removes style source from style source selections", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Primary Color")],
    ]);
    const styleSourceSelections: StyleSourceSelections = new Map([
      ["instance1", { instanceId: "instance1", values: ["token1", "local1"] }],
      ["instance2", { instanceId: "instance2", values: ["token1"] }],
      ["instance3", { instanceId: "instance3", values: ["local2"] }],
    ]);
    const styles: Styles = new Map();

    deleteStyleSourceMutable({
      styleSourceId: "token1",
      styleSources,
      styleSourceSelections,
      styles,
    });

    const selection1 = styleSourceSelections.get("instance1");
    expect(selection1?.values).toEqual(["local1"]);

    const selection2 = styleSourceSelections.get("instance2");
    expect(selection2?.values).toEqual([]);

    const selection3 = styleSourceSelections.get("instance3");
    expect(selection3?.values).toEqual(["local2"]);
  });

  test("deletes all styles associated with the style source", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Primary Color")],
    ]);
    const styleSourceSelections: StyleSourceSelections = new Map();
    const styles: Styles = new Map([
      [
        "token1:base:color",
        {
          breakpointId: "base",
          styleSourceId: "token1",
          property: "color",
          value: { type: "keyword", value: "red" },
        },
      ],
      [
        "token1:base:fontSize",
        {
          breakpointId: "base",
          styleSourceId: "token1",
          property: "fontSize",
          value: { type: "unit", value: 16, unit: "px" },
        },
      ],
      [
        "local1:base:display",
        {
          breakpointId: "base",
          styleSourceId: "local1",
          property: "display",
          value: { type: "keyword", value: "flex" },
        },
      ],
    ]);

    deleteStyleSourceMutable({
      styleSourceId: "token1",
      styleSources,
      styleSourceSelections,
      styles,
    });

    expect(styles.has("token1:base:color")).toBe(false);
    expect(styles.has("token1:base:fontSize")).toBe(false);
    expect(styles.has("local1:base:display")).toBe(true);
    expect(styles.size).toBe(1);
  });

  test("handles deletion of non-existent style source gracefully", () => {
    const styleSources: StyleSources = new Map();
    const styleSourceSelections: StyleSourceSelections = new Map();
    const styles: Styles = new Map();

    expect(() => {
      deleteStyleSourceMutable({
        styleSourceId: "non-existent",
        styleSources,
        styleSourceSelections,
        styles,
      });
    }).not.toThrow();
  });
});

describe("findUnusedTokens", () => {
  test("builds style source usages from selections", () => {
    const usages = getStyleSourceUsages([
      { instanceId: "box-1", values: ["token-1", "token-2"] },
      { instanceId: "box-2", values: ["token-1"] },
      { instanceId: "box-3", values: [] },
    ]);

    expect(usages.get("token-1")).toEqual(new Set(["box-1", "box-2"]));
    expect(usages.get("token-2")).toEqual(new Set(["box-1"]));
    expect(usages.has("token-3")).toBe(false);
  });

  test("identifies tokens with no usages", () => {
    const styleSources = sources([
      token("token1", "Used Token"),
      token("token2", "Unused Token"),
      token("token3", "Another Unused"),
      local("local1"),
    ]);
    const styleSourceUsages = new Map<string, Set<string>>([
      ["token1", new Set(["instance1", "instance2"])],
      ["token2", new Set()],
      ["local1", new Set(["instance3"])],
    ]);

    const unusedTokens = findUnusedTokens({ styleSources, styleSourceUsages });

    expect(unusedTokens).toContain("token2");
    expect(unusedTokens).toContain("token3");
    expect(unusedTokens).not.toContain("token1");
    expect(unusedTokens).not.toContain("local1");
    expect(unusedTokens.length).toBe(2);
  });

  test("returns empty array when all tokens are used", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Used Token 1")],
      ["token2", token("token2", "Used Token 2")],
    ]);
    const styleSourceUsages = new Map([
      ["token1", new Set(["instance1"])],
      ["token2", new Set(["instance2"])],
    ]);

    const unusedTokens = findUnusedTokens({ styleSources, styleSourceUsages });

    expect(unusedTokens).toEqual([]);
  });

  test("ignores local style sources", () => {
    const styleSources: StyleSources = new Map([
      ["local1", local("local1")],
      ["local2", local("local2")],
    ]);
    const styleSourceUsages = new Map();

    const unusedTokens = findUnusedTokens({ styleSources, styleSourceUsages });

    expect(unusedTokens).toEqual([]);
  });

  test("treats undefined usages as unused", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Unused Token")],
    ]);
    const styleSourceUsages = new Map();

    const unusedTokens = findUnusedTokens({ styleSources, styleSourceUsages });

    expect(unusedTokens).toEqual(["token1"]);
  });
});

describe("deleteStyleSourcesMutable", () => {
  test("deletes multiple style sources", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Token 1")],
      ["token2", token("token2", "Token 2")],
      ["token3", token("token3", "Token 3")],
    ]);
    const styleSourceSelections: StyleSourceSelections = new Map();
    const styles: Styles = new Map();

    deleteStyleSourcesMutable({
      styleSourceIds: ["token1", "token3"],
      styleSources,
      styleSourceSelections,
      styles,
    });

    expect(styleSources.has("token1")).toBe(false);
    expect(styleSources.has("token2")).toBe(true);
    expect(styleSources.has("token3")).toBe(false);
  });

  test("removes deleted style sources from all selections", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Token 1")],
      ["token2", token("token2", "Token 2")],
    ]);
    const styleSourceSelections: StyleSourceSelections = new Map([
      [
        "instance1",
        { instanceId: "instance1", values: ["token1", "token2", "local1"] },
      ],
      ["instance2", { instanceId: "instance2", values: ["token1"] }],
    ]);
    const styles: Styles = new Map();

    deleteStyleSourcesMutable({
      styleSourceIds: ["token1", "token2"],
      styleSources,
      styleSourceSelections,
      styles,
    });

    const selection1 = styleSourceSelections.get("instance1");
    expect(selection1?.values).toEqual(["local1"]);

    const selection2 = styleSourceSelections.get("instance2");
    expect(selection2?.values).toEqual([]);
  });

  test("deletes all associated styles", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Token 1")],
      ["token2", token("token2", "Token 2")],
    ]);
    const styleSourceSelections: StyleSourceSelections = new Map();
    const styles: Styles = new Map([
      [
        "token1:base:color",
        {
          breakpointId: "base",
          styleSourceId: "token1",
          property: "color",
          value: { type: "keyword", value: "red" },
        },
      ],
      [
        "token2:base:fontSize",
        {
          breakpointId: "base",
          styleSourceId: "token2",
          property: "fontSize",
          value: { type: "unit", value: 16, unit: "px" },
        },
      ],
      [
        "local1:base:display",
        {
          breakpointId: "base",
          styleSourceId: "local1",
          property: "display",
          value: { type: "keyword", value: "flex" },
        },
      ],
    ]);

    deleteStyleSourcesMutable({
      styleSourceIds: ["token1", "token2"],
      styleSources,
      styleSourceSelections,
      styles,
    });

    expect(styles.has("token1:base:color")).toBe(false);
    expect(styles.has("token2:base:fontSize")).toBe(false);
    expect(styles.has("local1:base:display")).toBe(true);
    expect(styles.size).toBe(1);
  });

  test("handles empty array of style source IDs", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Token 1")],
    ]);
    const styleSourceSelections: StyleSourceSelections = new Map();
    const styles: Styles = new Map();

    deleteStyleSourcesMutable({
      styleSourceIds: [],
      styleSources,
      styleSourceSelections,
      styles,
    });

    expect(styleSources.has("token1")).toBe(true);
  });
});

describe("validateAndRenameStyleSource", () => {
  test("returns undefined for valid rename", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Old Name")],
      ["token2", token("token2", "Other Token")],
    ]);

    const error = validateAndRenameStyleSource({
      id: "token1",
      name: "New Name",
      styleSources,
    });

    expect(error).toBeUndefined();
  });

  test("returns minlength error for empty name", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Old Name")],
    ]);

    const error = validateAndRenameStyleSource({
      id: "token1",
      name: "",
      styleSources,
    });

    expect(error).toEqual({ type: "minlength", id: "token1" });
  });

  test("returns minlength error for whitespace-only name", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Old Name")],
    ]);

    const error = validateAndRenameStyleSource({
      id: "token1",
      name: "   ",
      styleSources,
    });

    expect(error).toEqual({ type: "minlength", id: "token1" });
  });

  test("returns duplicate error when name already exists", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Primary Color")],
      ["token2", token("token2", "Secondary Color")],
    ]);

    const error = validateAndRenameStyleSource({
      id: "token1",
      name: "Secondary Color",
      styleSources,
    });

    expect(error).toEqual({ type: "duplicate", id: "token1" });
  });

  test("allows renaming to same name (no change)", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Primary Color")],
    ]);

    const error = validateAndRenameStyleSource({
      id: "token1",
      name: "Primary Color",
      styleSources,
    });

    expect(error).toBeUndefined();
  });

  test("ignores local style sources when checking duplicates", () => {
    const styleSources = sources([
      token("token1", "Primary Color"),
      local("local1"),
    ]);

    const error = validateAndRenameStyleSource({
      id: "token1",
      name: "Some Name",
      styleSources,
    });

    expect(error).toBeUndefined();
  });
});

describe("renameStyleSourceMutable", () => {
  test("renames a token style source", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Old Name")],
    ]);

    renameStyleSourceMutable({
      id: "token1",
      name: "New Name",
      styleSources,
    });

    const styleSource = styleSources.get("token1");
    expect(styleSource?.type).toBe("token");
    if (styleSource?.type === "token") {
      expect(styleSource.name).toBe("New Name");
    }
  });

  test("does not rename local style source", () => {
    const styleSources: StyleSources = new Map([["local1", local("local1")]]);

    renameStyleSourceMutable({
      id: "local1",
      name: "New Name",
      styleSources,
    });

    const styleSource = styleSources.get("local1");
    expect(styleSource?.type).toBe("local");
  });

  test("handles non-existent style source gracefully", () => {
    const styleSources: StyleSources = new Map();

    expect(() => {
      renameStyleSourceMutable({
        id: "non-existent",
        name: "New Name",
        styleSources,
      });
    }).not.toThrow();
  });

  test("preserves other properties of the style source", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Old Name")],
    ]);

    renameStyleSourceMutable({
      id: "token1",
      name: "New Name",
      styleSources,
    });

    const styleSource = styleSources.get("token1");
    expect(styleSource?.id).toBe("token1");
    expect(styleSource?.type).toBe("token");
  });
});

describe("toggleStyleSourceLockMutable", () => {
  test("locks a token style source", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Token")],
    ]);

    toggleStyleSourceLockMutable({
      id: "token1",
      locked: true,
      styleSources,
    });

    expect(styleSources.get("token1")).toEqual({
      type: "token",
      id: "token1",
      name: "Token",
      locked: true,
    });
  });

  test("unlocks a token style source by removing the locked field", () => {
    const styleSources: StyleSources = new Map([
      ["token1", token("token1", "Token", { locked: true })],
    ]);

    toggleStyleSourceLockMutable({
      id: "token1",
      locked: false,
      styleSources,
    });

    expect(styleSources.get("token1")).toEqual({
      type: "token",
      id: "token1",
      name: "Token",
    });
  });

  test("does not lock local style sources", () => {
    const styleSources: StyleSources = new Map([["local1", local("local1")]]);

    toggleStyleSourceLockMutable({
      id: "local1",
      locked: true,
      styleSources,
    });

    expect(styleSources.get("local1")).toEqual({
      type: "local",
      id: "local1",
    });
  });
});

describe("isStyleSourceLocked", () => {
  test("returns true only for locked tokens", () => {
    expect(
      isStyleSourceLocked({
        type: "token",
        id: "token1",
        name: "Token",
        locked: true,
      })
    ).toBe(true);
    expect(
      isStyleSourceLocked({
        type: "token",
        id: "token1",
        name: "Token",
      })
    ).toBe(false);
    expect(isStyleSourceLocked({ type: "local", id: "local1" })).toBe(false);
    expect(isStyleSourceLocked(undefined)).toBe(false);
  });
});

describe("deleteLocalStyleSourcesMutable", () => {
  test("deletes local style sources from styleSources map", () => {
    const localStyleSourceIds = new Set(["local1", "local2"]);
    const styleSources = sources([
      local("local1"),
      local("local2"),
      local("local3"),
      token("token1", "Token"),
    ]);
    const styles: Styles = new Map();

    deleteLocalStyleSourcesMutable({
      localStyleSourceIds,
      styleSources,
      styles,
    });

    expect(styleSources.has("local1")).toBe(false);
    expect(styleSources.has("local2")).toBe(false);
    expect(styleSources.has("local3")).toBe(true);
    expect(styleSources.has("token1")).toBe(true);
  });

  test("deletes styles associated with local style sources", () => {
    const localStyleSourceIds = new Set(["local1", "local2"]);
    const styleSources: StyleSources = new Map([
      ["local1", local("local1")],
      ["local2", local("local2")],
    ]);
    const styles: Styles = new Map([
      [
        "local1:base:color",
        {
          breakpointId: "base",
          styleSourceId: "local1",
          property: "color",
          value: { type: "keyword", value: "red" },
        },
      ],
      [
        "local2:base:fontSize",
        {
          breakpointId: "base",
          styleSourceId: "local2",
          property: "fontSize",
          value: { type: "unit", value: 16, unit: "px" },
        },
      ],
      [
        "local3:base:display",
        {
          breakpointId: "base",
          styleSourceId: "local3",
          property: "display",
          value: { type: "keyword", value: "flex" },
        },
      ],
    ]);

    deleteLocalStyleSourcesMutable({
      localStyleSourceIds,
      styleSources,
      styles,
    });

    expect(styles.has("local1:base:color")).toBe(false);
    expect(styles.has("local2:base:fontSize")).toBe(false);
    expect(styles.has("local3:base:display")).toBe(true);
    expect(styles.size).toBe(1);
  });

  test("handles empty set of local style source IDs", () => {
    const localStyleSourceIds = new Set<string>();
    const styleSources: StyleSources = new Map([["local1", local("local1")]]);
    const styles: Styles = new Map();

    deleteLocalStyleSourcesMutable({
      localStyleSourceIds,
      styleSources,
      styles,
    });

    expect(styleSources.has("local1")).toBe(true);
  });
});
describe("findDuplicateTokens", () => {
  const findDuplicates = ({
    styleSources,
    styles,
    breakpoints = baseBreakpoints,
  }: {
    styleSources: StyleSource[];
    styles: StyleDecl[];
    breakpoints?: Breakpoint[] | Map<string, Breakpoint>;
  }) =>
    findDuplicateTokens({
      styleSources: toMap(styleSources),
      styles: createStyleDeclMap(styles),
      breakpoints: Array.isArray(breakpoints)
        ? toMap(breakpoints)
        : breakpoints,
    });

  test("finds tokens with identical styles", () => {
    const duplicates = findDuplicates({
      styleSources: [
        { type: "token", id: "token1", name: "Primary Red" },
        { type: "token", id: "token2", name: "Accent Red" },
        { type: "token", id: "token3", name: "Blue" },
        { type: "local", id: "local1" },
      ],
      styles: [
        createStyleDecl("token1", "base", "color", {
          type: "keyword",
          value: "red",
        }),
        createStyleDecl("token2", "base", "color", {
          type: "keyword",
          value: "red",
        }),
        createStyleDecl("token3", "base", "color", {
          type: "keyword",
          value: "blue",
        }),
      ],
    });

    expect(duplicates.size).toBe(2);
    expect(duplicates.get("token1")).toEqual(["token2"]);
    expect(duplicates.get("token2")).toEqual(["token1"]);
    expect(duplicates.has("token3")).toBe(false);
    expect(duplicates.has("local1")).toBe(false);
  });

  test("finds tokens with same name", () => {
    const duplicates = findDuplicates({
      styleSources: [
        { type: "token", id: "token1", name: "Primary" },
        { type: "token", id: "token2", name: "Primary" },
        { type: "token", id: "token3", name: "Secondary" },
      ],
      styles: [
        createStyleDecl("token1", "base", "color", {
          type: "keyword",
          value: "red",
        }),
        createStyleDecl("token2", "base", "color", {
          type: "keyword",
          value: "blue",
        }),
        createStyleDecl("token3", "base", "color", {
          type: "keyword",
          value: "green",
        }),
      ],
    });

    expect(duplicates.size).toBe(2);
    expect(duplicates.get("token1")).toEqual(["token2"]);
    expect(duplicates.get("token2")).toEqual(["token1"]);
    expect(duplicates.has("token3")).toBe(false);
  });

  test("finds tokens with same name AND same styles without duplicating", () => {
    const duplicates = findDuplicates({
      styleSources: [
        { type: "token", id: "token1", name: "Primary" },
        { type: "token", id: "token2", name: "Primary" },
      ],
      styles: [
        createStyleDecl("token1", "base", "color", {
          type: "keyword",
          value: "red",
        }),
        createStyleDecl("token2", "base", "color", {
          type: "keyword",
          value: "red",
        }),
      ],
    });

    expect(duplicates.size).toBe(2);
    // Should list each token only once, not twice (once for name, once for styles)
    expect(duplicates.get("token1")).toEqual(["token2"]);
    expect(duplicates.get("token2")).toEqual(["token1"]);
  });

  test("finds mixed duplicates: some by style, some by name", () => {
    const duplicates = findDuplicates({
      styleSources: [
        { type: "token", id: "token1", name: "Red A" },
        { type: "token", id: "token2", name: "Red B" },
        { type: "token", id: "token3", name: "Duplicate Name" },
        { type: "token", id: "token4", name: "Duplicate Name" },
      ],
      styles: [
        createStyleDecl("token1", "base", "color", {
          type: "keyword",
          value: "red",
        }),
        createStyleDecl("token2", "base", "color", {
          type: "keyword",
          value: "red",
        }),
        createStyleDecl("token3", "base", "color", {
          type: "keyword",
          value: "blue",
        }),
        createStyleDecl("token4", "base", "color", {
          type: "keyword",
          value: "green",
        }),
      ],
    });

    expect(duplicates.size).toBe(4);
    expect(duplicates.get("token1")).toEqual(["token2"]);
    expect(duplicates.get("token2")).toEqual(["token1"]);
    expect(duplicates.get("token3")).toEqual(["token4"]);
    expect(duplicates.get("token4")).toEqual(["token3"]);
  });

  test("finds multiple groups of duplicates", () => {
    const duplicates = findDuplicates({
      styleSources: [
        { type: "token", id: "token1", name: "Red 1" },
        { type: "token", id: "token2", name: "Red 2" },
        { type: "token", id: "token3", name: "Blue 1" },
        { type: "token", id: "token4", name: "Blue 2" },
        { type: "token", id: "token5", name: "Blue 3" },
      ],
      styles: [
        createStyleDecl("token1", "base", "color", {
          type: "keyword",
          value: "red",
        }),
        createStyleDecl("token2", "base", "color", {
          type: "keyword",
          value: "red",
        }),
        createStyleDecl("token3", "base", "color", {
          type: "keyword",
          value: "blue",
        }),
        createStyleDecl("token4", "base", "color", {
          type: "keyword",
          value: "blue",
        }),
        createStyleDecl("token5", "base", "color", {
          type: "keyword",
          value: "blue",
        }),
      ],
    });

    expect(duplicates.size).toBe(5);
    expect(duplicates.get("token1")).toEqual(["token2"]);
    expect(duplicates.get("token2")).toEqual(["token1"]);
    expect(duplicates.get("token3")).toEqual(["token4", "token5"]);
    expect(duplicates.get("token4")).toEqual(["token3", "token5"]);
    expect(duplicates.get("token5")).toEqual(["token3", "token4"]);
  });

  test("returns empty map when no duplicates exist", () => {
    const duplicates = findDuplicates({
      styleSources: [
        { type: "token", id: "token1", name: "Red" },
        { type: "token", id: "token2", name: "Blue" },
      ],
      styles: [
        createStyleDecl("token1", "base", "color", {
          type: "keyword",
          value: "red",
        }),
        createStyleDecl("token2", "base", "color", {
          type: "keyword",
          value: "blue",
        }),
      ],
    });

    expect(duplicates.size).toBe(0);
  });

  test("compares tokens across breakpoints and states", () => {
    const duplicates = findDuplicates({
      breakpoints: [
        { id: "base", label: "base" },
        { id: "tablet", label: "tablet", minWidth: 768 },
      ],
      styleSources: [
        { type: "token", id: "token1", name: "Token 1" },
        { type: "token", id: "token2", name: "Token 2" },
      ],
      styles: [
        createStyleDecl("token1", "base", "color", {
          type: "keyword",
          value: "red",
        }),
        {
          ...createStyleDecl("token1", "tablet", "color", {
            type: "keyword",
            value: "blue",
          }),
          state: ":hover",
        },
        createStyleDecl("token2", "base", "color", {
          type: "keyword",
          value: "red",
        }),
        {
          ...createStyleDecl("token2", "tablet", "color", {
            type: "keyword",
            value: "blue",
          }),
          state: ":hover",
        },
      ],
    });

    expect(duplicates.size).toBe(2);
    expect(duplicates.get("token1")).toEqual(["token2"]);
    expect(duplicates.get("token2")).toEqual(["token1"]);
  });

  test("ignores local style sources", () => {
    const duplicates = findDuplicates({
      styleSources: [
        { type: "local", id: "local1" },
        { type: "local", id: "local2" },
      ],
      styles: [
        createStyleDecl("local1", "base", "color", {
          type: "keyword",
          value: "red",
        }),
        createStyleDecl("local2", "base", "color", {
          type: "keyword",
          value: "red",
        }),
      ],
    });

    expect(duplicates.size).toBe(0);
  });

  test("handles tokens with no styles", () => {
    const duplicates = findDuplicates({
      styleSources: [
        { type: "token", id: "token1", name: "Empty 1" },
        { type: "token", id: "token2", name: "Empty 2" },
        { type: "token", id: "token3", name: "With Styles" },
      ],
      styles: [
        createStyleDecl("token3", "base", "color", {
          type: "keyword",
          value: "red",
        }),
      ],
    });

    // Empty tokens should be considered duplicates of each other
    expect(duplicates.size).toBe(2);
    expect(duplicates.get("token1")).toEqual(["token2"]);
    expect(duplicates.get("token2")).toEqual(["token1"]);
    expect(duplicates.has("token3")).toBe(false);
  });
});

describe("updateStyleDeclarations CSS-string support", () => {
  const createStyleState = (
    overrides: Partial<{
      breakpoints: Map<string, Breakpoint>;
      instances: Map<string, Instance>;
      styleSources: StyleSources;
      styleSourceSelections: StyleSourceSelections;
      styles: Styles;
    }> = {}
  ) => ({
    breakpoints:
      overrides.breakpoints ??
      new Map<string, Breakpoint>([
        ["base", { id: "base", label: "Base" }],
        ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
      ]),
    instances:
      overrides.instances ??
      new Map<string, Instance>([
        ["box", instance("box")],
        ["box2", instance("box2")],
      ]),
    styleSources:
      overrides.styleSources ??
      new Map<string, StyleSource>([
        ["box-local", { type: "local", id: "box-local" }],
        ["box2-local", { type: "local", id: "box2-local" }],
        ["root-local", { type: "local", id: "root-local" }],
      ]),
    styleSourceSelections:
      overrides.styleSourceSelections ??
      new Map<string, StyleSourceSelection>([
        ["box", { instanceId: "box", values: ["box-local"] }],
        ["box2", { instanceId: "box2", values: ["box2-local"] }],
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
      ]),
    styles: overrides.styles ?? new Map<string, StyleDecl>(),
  });

  const getStylePatches = (
    mutation: ReturnType<typeof updateStyleDeclarations>
  ) =>
    mutation.payload
      .filter((change) => change.namespace === "styles")
      .flatMap((change) => change.patches)
      .flatMap((patch) =>
        patch.op === "remove" ? [] : [patch.value as StyleDecl]
      );

  test("validates cssStyleUpdateInput alongside legacy structured styleUpdateInput", () => {
    expect(
      cssStyleUpdateInput.safeParse({
        instanceId: "box",
        css: "color: red;",
      }).success
    ).toBe(true);
    expect(
      cssStyleUpdateInput.safeParse({
        instanceId: "box",
        css: "",
      }).success
    ).toBe(false);
    expect(
      styleUpdateDeclarationsInput.safeParse({
        updates: [
          {
            instanceId: "box",
            css: "color: red;",
          },
          {
            instanceId: "box",
            property: "opacity",
            value: { type: "unit", value: 0.5, unit: "number" },
          },
        ],
      }).success
    ).toBe(true);
    expect(
      styleUpdateDeclarationsInput.safeParse({
        updates: [
          {
            instanceId: "box",
            css: "color: red;",
            property: "color",
            value: { type: "keyword", value: "red" },
          },
        ],
      }).success
    ).toBe(false);
  });

  test("rejects @keyframes on non-root instances, tokens, and tag style sources", () => {
    const state = createStyleState();
    expect(() =>
      updateStyleDeclarations(
        state,
        styleUpdateDeclarationsInput.parse({
          updates: [
            {
              instanceId: "box",
              css: "@keyframes fade-in { from { opacity: 0; } to { opacity: 1; } } animation: fade-in 300ms ease-out;",
            },
          ],
        }),
        { createId: () => "generated-id" }
      )
    ).toThrow("Global keyframes can only be defined on Global Root");

    expect(() =>
      updateStyleDeclarations(
        state,
        styleUpdateDeclarationsInput.parse({
          updates: [
            {
              instanceId: "box",
              property: "@keyframes fade-in",
              value: {
                type: "keyframes",
                value: [
                  {
                    offset: 0,
                    styles: {
                      opacity: { type: "unit", value: 0, unit: "number" },
                    },
                  },
                ],
              },
            },
          ],
        }),
        { createId: () => "generated-id" }
      )
    ).toThrow("Global keyframes can only be defined on Global Root");

    // Rejects @keyframes on a token even when attached to :root
    state.styleSources.set("root-token", {
      type: "token",
      id: "root-token",
      name: "Theme",
    });
    state.styleSourceSelections.set(ROOT_INSTANCE_ID, {
      instanceId: ROOT_INSTANCE_ID,
      values: ["root-token", "root-local"],
    });
    expect(() =>
      updateSelectedStyleDeclarations(state, {
        updates: [
          {
            instanceId: ROOT_INSTANCE_ID,
            styleSourceId: "root-token",
            property: "@keyframes tokenAnim",
            value: {
              type: "keyframes",
              value: [
                {
                  offset: 0,
                  styles: {
                    opacity: { type: "unit", value: 0, unit: "number" },
                  },
                },
              ],
            },
          },
        ],
      })
    ).toThrow("Global keyframes can only be defined on Global Root");

    // Rejects @keyframes when pairing :root with a local style source not attached to :root
    expect(() =>
      updateSelectedStyleDeclarations(state, {
        updates: [
          {
            instanceId: ROOT_INSTANCE_ID,
            styleSourceId: "box-local",
            property: "@keyframes foreignLocalAnim",
            value: {
              type: "keyframes",
              value: [
                {
                  offset: 0,
                  styles: {
                    opacity: { type: "unit", value: 0, unit: "number" },
                  },
                },
              ],
            },
          },
        ],
      })
    ).toThrow("Global keyframes can only be defined on Global Root");

    // Allows @keyframes when styleSourceId is a local style source attached to :root
    const allowedRootSelected = updateSelectedStyleDeclarations(state, {
      updates: [
        {
          instanceId: ROOT_INSTANCE_ID,
          styleSourceId: "root-local",
          property: "@keyframes rootLocalAnim",
          value: {
            type: "keyframes",
            value: [
              {
                offset: 0,
                styles: {
                  opacity: { type: "unit", value: 0, unit: "number" },
                },
              },
            ],
          },
        },
      ],
    });
    expect(allowedRootSelected.result.styleKeys).toEqual([
      "root-local:base:@keyframes rootLocalAnim:",
    ]);
  });

  test("stores standard named @keyframes on :root, supports idempotent updates, get-styles, and delete-styles", () => {
    const state = createStyleState();
    const mutation = updateStyleDeclarations(
      state,
      styleUpdateDeclarationsInput.parse({
        updates: [
          {
            instanceId: ROOT_INSTANCE_ID,
            css: "@keyframes bounce { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-20px); } }",
          },
          {
            instanceId: "box",
            css: "animation: bounce 1s ease-in-out infinite;",
          },
          {
            instanceId: "box",
            property: "opacity",
            value: { type: "unit", value: 0.9, unit: "number" },
          },
        ],
      }),
      { createId: () => "unused" }
    );

    const written = getStylePatches(mutation);
    const rootBounce = written.find(
      (decl) =>
        decl.styleSourceId === "root-local" &&
        decl.property === "@keyframes bounce"
    );
    expect(rootBounce).toBeDefined();
    expect(rootBounce?.value.type).toBe("keyframes");
    if (rootBounce?.value.type === "keyframes") {
      expect(rootBounce.value.value.map((stop) => stop.offset)).toEqual([
        0, 0.5, 1,
      ]);
      expect(
        rootBounce.value.value.map((stop) => toValue(stop.styles.transform))
      ).toEqual(["translateY(0)", "translateY(-20px)", "translateY(0)"]);
    }
    expect(
      written.find(
        (decl) =>
          decl.styleSourceId === "box-local" &&
          decl.property === "animationName"
      )?.value
    ).toEqual({ type: "unparsed", value: "bounce" });
    expect(
      written.find(
        (decl) =>
          decl.styleSourceId === "box-local" && decl.property === "opacity"
      )?.value
    ).toEqual({ type: "unit", value: 0.9, unit: "number" });

    for (const decl of written) {
      state.styles.set(getStyleDeclKey(decl), decl);
    }

    // Re-updating :root @keyframes is idempotent
    const repeatGlobal = updateStyleDeclarations(
      state,
      styleUpdateDeclarationsInput.parse({
        updates: [
          {
            instanceId: ROOT_INSTANCE_ID,
            css: "@keyframes bounce { from { opacity: 0.5; } to { opacity: 1; } }",
          },
        ],
      }),
      { createId: () => "unused" }
    );
    const repeatGlobalPatches = repeatGlobal.payload
      .filter((change) => change.namespace === "styles")
      .flatMap((change) => change.patches);
    expect(repeatGlobalPatches).toHaveLength(1);
    expect(repeatGlobalPatches[0]).toMatchObject({
      op: "replace",
      path: ["root-local:base:@keyframes bounce:"],
    });

    // getStyleDeclarations and deleteStyleDeclarations match :root @keyframes directly by CSS name
    const fetchedByName = getStyleDeclarations(state, {
      instanceIds: [ROOT_INSTANCE_ID],
      property: "@keyframes bounce",
      verbose: true,
    });
    expect(fetchedByName.declarations).toHaveLength(1);
    expect(fetchedByName.declarations[0]).toMatchObject({
      property: "@keyframes bounce",
    });
    const deleteByName = deleteStyleDeclarations(state, {
      deletions: [
        { instanceId: ROOT_INSTANCE_ID, property: "@keyframes bounce" },
      ],
    });
    expect(deleteByName.result.styleKeys).toEqual([
      "root-local:base:@keyframes bounce:",
    ]);
  });

  test("preserves breakpoint and state coordinates and rejects unmapped responsive @media instead of flattening", () => {
    const state = createStyleState();
    const mutation = updateStyleDeclarations(
      state,
      styleUpdateDeclarationsInput.parse({
        updates: [
          {
            instanceId: ROOT_INSTANCE_ID,
            css: `
              @keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }
              @media (max-width: 767px) {
                @keyframes fade-in { from { opacity: 0.5; } to { opacity: 1; } }
              }
            `,
          },
          {
            instanceId: "box",
            css: `
              animation: fade-in 300ms ease;
              @media (max-width: 767px) {
                color: blue;
              }
            `,
          },
          {
            instanceId: "box",
            breakpoint: "mobile",
            state: ":hover",
            css: "background-color: green;",
          },
        ],
      }),
      { createId: () => "unused" }
    );

    const written = getStylePatches(mutation);
    expect(
      written.find(
        (decl) =>
          decl.breakpointId === "base" && decl.property === "@keyframes fade-in"
      )
    ).toBeDefined();
    expect(
      written.find(
        (decl) =>
          decl.breakpointId === "mobile" &&
          decl.property === "@keyframes fade-in"
      )
    ).toBeDefined();
    expect(
      written.find(
        (decl) => decl.breakpointId === "mobile" && decl.property === "color"
      )?.value
    ).toEqual({ type: "keyword", value: "blue" });
    expect(
      written.find(
        (decl) =>
          decl.breakpointId === "mobile" &&
          decl.state === ":hover" &&
          decl.property === "backgroundColor"
      )?.value
    ).toEqual({ type: "keyword", value: "green" });

    // Unmatched @media must fail rather than flattening onto base
    expect(() =>
      updateStyleDeclarations(
        state,
        styleUpdateDeclarationsInput.parse({
          updates: [
            {
              instanceId: "box",
              css: "@media (max-width: 500px) { color: blue; }",
            },
          ],
        }),
        { createId: () => "unused" }
      )
    ).toThrow('Breakpoint matching "@media (max-width:500px)" not found');

    // Combining explicit breakpoint with @media must fail loudly
    expect(() =>
      updateStyleDeclarations(
        state,
        styleUpdateDeclarationsInput.parse({
          updates: [
            {
              instanceId: "box",
              breakpoint: "mobile",
              css: "@media (max-width: 767px) { color: blue; }",
            },
          ],
        }),
        { createId: () => "unused" }
      )
    ).toThrow(
      "Cannot combine @media rules in css with an explicit breakpoint id"
    );

    // Nested @media rules must be rejected instead of silently collapsing to the inner breakpoint
    expect(() =>
      updateStyleDeclarations(
        state,
        styleUpdateDeclarationsInput.parse({
          updates: [
            {
              instanceId: "box",
              css: "@media (min-width: 1024px) { @media (min-width: 768px) { color: red; } }",
            },
          ],
        }),
        { createId: () => "unused" }
      )
    ).toThrow("Nested @media rules are not supported");

    // Unsupported @media and stateful @keyframes must fail loudly
    expect(() =>
      updateStyleDeclarations(
        state,
        styleUpdateDeclarationsInput.parse({
          updates: [
            {
              instanceId: "box",
              css: "@media print { color: black; }",
            },
          ],
        }),
        { createId: () => "unused" }
      )
    ).toThrow("Unsupported @media rule");

    expect(() =>
      updateStyleDeclarations(
        state,
        styleUpdateDeclarationsInput.parse({
          updates: [
            {
              instanceId: ROOT_INSTANCE_ID,
              state: ":hover",
              css: "@keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }",
            },
          ],
        }),
        { createId: () => "unused" }
      )
    ).toThrow("Keyframes declarations cannot have a state selector");
  });

  test("rejects invalid @keyframes stop declarations, handles case-insensitive @media, and respects createLocalIfMissing order", () => {
    const state = createStyleState();

    // Invalid declaration inside a keyframe stop must fail loudly instead of silently dropping
    expect(() =>
      updateStyleDeclarations(
        state,
        styleUpdateDeclarationsInput.parse({
          updates: [
            {
              instanceId: ROOT_INSTANCE_ID,
              css: "@keyframes fade-in { from { opacity: not-a-number; } to { opacity: 1; } }",
            },
          ],
        }),
        { createId: () => "unused" }
      )
    ).toThrow('Invalid CSS value for property "opacity" in @keyframes');

    // Case-insensitive @media only screen + PX width maps both declarations and @keyframes to mobile
    const mediaMutation = updateStyleDeclarations(
      state,
      styleUpdateDeclarationsInput.parse({
        updates: [
          {
            instanceId: ROOT_INSTANCE_ID,
            css: "@media only screen and (MAX-WIDTH: 767PX) { color: blue; @keyframes pop { from { opacity: 0; } to { opacity: 1; } } }",
          },
        ],
      }),
      { createId: () => "unused" }
    );
    const mediaWritten = getStylePatches(mediaMutation);
    expect(
      mediaWritten.find(
        (decl) => decl.breakpointId === "mobile" && decl.property === "color"
      )?.value
    ).toEqual({ type: "keyword", value: "blue" });
    expect(
      mediaWritten.find(
        (decl) =>
          decl.breakpointId === "mobile" && decl.property === "@keyframes pop"
      )
    ).toBeDefined();

    // Structured update with createLocalIfMissing: false before a CSS update on the same missing instance still fails
    const emptySourceState = createStyleState({
      styleSources: new Map(),
      styleSourceSelections: new Map(),
    });
    expect(() =>
      updateStyleDeclarations(
        emptySourceState,
        styleUpdateDeclarationsInput.parse({
          updates: [
            {
              instanceId: "box",
              property: "color",
              value: { type: "keyword", value: "red" },
              createLocalIfMissing: false,
            },
            {
              instanceId: "box",
              css: "opacity: 0.5;",
            },
          ],
        }),
        { createId: () => "local-1" }
      )
    ).toThrow("Local style source not found for instance");
  });

  test("getStyleDeclarations propertyFilter matches global @keyframes by name", () => {
    const heroDecl: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes heroReveal",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
        ],
      },
    };
    const otherDecl: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fadeOut",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 0 } },
          },
        ],
      },
    };
    const styleSources: StyleSources = new Map([
      ["root-local", { id: "root-local", type: "local" }],
    ]);
    const styleSourceSelections: StyleSourceSelections = new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
    ]);
    const styles: Styles = new Map([
      [getStyleDeclKey(heroDecl), heroDecl],
      [getStyleDeclKey(otherDecl), otherDecl],
    ]);

    const byNameFragment = getStyleDeclarations(
      { styles, styleSources, styleSourceSelections },
      { instanceIds: [ROOT_INSTANCE_ID], propertyFilter: "heroReveal" }
    );
    expect(byNameFragment.declarations).toHaveLength(1);
    expect(byNameFragment.declarations[0]?.property).toBe(
      "@keyframes heroReveal"
    );

    const byPrefixedFragment = getStyleDeclarations(
      { styles, styleSources, styleSourceSelections },
      { instanceIds: [ROOT_INSTANCE_ID], propertyFilter: "@keyframes hero" }
    );
    expect(byPrefixedFragment.declarations).toHaveLength(1);
    expect(byPrefixedFragment.declarations[0]?.property).toBe(
      "@keyframes heroReveal"
    );
  });

  test("extractDesignToken skips @keyframes on Global Root and replaceStyleValues only replaces @keyframes on Global Root", () => {
    const kfFrom: StyleValue = {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    };
    const kfTo: StyleValue = {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.25 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    };
    const rootColor: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "red" },
    };
    const rootKf: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fadeIn",
      value: kfFrom,
    };
    const strayBoxKf: StyleDecl = {
      styleSourceId: "box-local",
      breakpointId: "base",
      property: "@keyframes fadeIn",
      value: kfFrom,
    };
    const styleSources: StyleSources = new Map([
      ["root-local", { id: "root-local", type: "local" }],
      ["box-local", { id: "box-local", type: "local" }],
    ]);
    const styleSourceSelections: StyleSourceSelections = new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
      ["box", { instanceId: "box", values: ["box-local"] }],
    ]);
    const styles: Styles = new Map([
      [getStyleDeclKey(rootColor), rootColor],
      [getStyleDeclKey(rootKf), rootKf],
      [getStyleDeclKey(strayBoxKf), strayBoxKf],
    ]);

    const extracted = createDesignTokenExtractionPayload({
      tokenId: "tok-1",
      tokenName: "RootToken",
      instanceIds: [ROOT_INSTANCE_ID],
      styleSources,
      styleSourceSelections: styleSourceSelections.values(),
      styles: styles.values(),
    });
    expect(extracted.styleKeys).toEqual(["tok-1:base:color:"]);

    const replaced = replaceStyleValues(
      {
        pages: undefined,
        instances: new Map([
          [
            "box",
            { type: "instance", id: "box", component: "Box", children: [] },
          ],
        ]),
        styleSources,
        styleSourceSelections,
        styles,
      },
      {
        property: "@keyframes fadeIn",
        fromValue: kfFrom,
        toValue: kfTo,
      }
    );
    expect(replaced.result.styleKeys).toEqual([
      "root-local:base:@keyframes fadeIn:",
    ]);
  });

  test("convertLocalStyleSourceToToken preserves Global Root @keyframes on a newly attached root local source", () => {
    const kfValue: StyleValue = {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    };
    const rootColor: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "red" },
    };
    const rootBaseKf: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fadeIn",
      value: kfValue,
    };
    const rootMobileKf: StyleDecl = {
      styleSourceId: "root-local",
      breakpointId: "mobile",
      property: "@keyframes fadeIn",
      value: kfValue,
    };
    const state = createStyleState({
      styles: new Map([
        [getStyleDeclKey(rootColor), rootColor],
        [getStyleDeclKey(rootBaseKf), rootBaseKf],
        [getStyleDeclKey(rootMobileKf), rootMobileKf],
      ]),
    });

    const mutation = convertLocalStyleSourceToToken(
      state,
      {
        instanceId: ROOT_INSTANCE_ID,
        styleSourceId: "root-local",
        name: "Root Theme",
      },
      { createId: () => "root-local-preserved" }
    );

    expect(mutation.result).toEqual({ styleSourceId: "root-local" });
    expect(mutation.invalidatesNamespaces).toEqual([
      "styles",
      "styleSources",
      "styleSourceSelections",
    ]);

    const next = applyBuilderPatchTransactions(state, [
      { id: "convert", payload: mutation.payload },
    ]).state;
    expect(next.styleSources?.get("root-local")).toEqual({
      type: "token",
      id: "root-local",
      name: "Root Theme",
    });
    expect(next.styleSources?.get("root-local-preserved")).toEqual({
      type: "local",
      id: "root-local-preserved",
    });
    expect(next.styleSourceSelections?.get(ROOT_INSTANCE_ID)?.values).toEqual([
      "root-local",
      "root-local-preserved",
    ]);
    // Ordinary declaration stays on the converted token
    expect(next.styles?.get("root-local:base:color:")?.value).toEqual({
      type: "keyword",
      value: "red",
    });
    // Keyframes moved off the converted token onto the newly attached root local source
    expect(next.styles?.has("root-local:base:@keyframes fadeIn:")).toBe(false);
    expect(next.styles?.has("root-local:mobile:@keyframes fadeIn:")).toBe(
      false
    );
    expect(
      next.styles?.get("root-local-preserved:base:@keyframes fadeIn:")?.value
    ).toEqual(kfValue);
    expect(
      next.styles?.get("root-local-preserved:mobile:@keyframes fadeIn:")?.value
    ).toEqual(kfValue);

    const attach = convertLocalStyleSourceToToken(
      state,
      { instanceId: "box", styleSourceId: "root-local" },
      { createId: () => "preserved" }
    );
    expect(
      attach.payload.find(
        (change) => change.namespace === "styleSourceSelections"
      )?.patches
    ).toEqual([
      { op: "add", path: ["box", "values", 1], value: "root-local" },
      { op: "add", path: [ROOT_INSTANCE_ID, "values", 1], value: "preserved" },
    ]);

    // Converting a root local source without keyframes does not create an extra local source or touch styles
    const noKeyframesState = createStyleState({
      styles: new Map([[getStyleDeclKey(rootColor), rootColor]]),
    });
    const noKeyframesMutation = convertLocalStyleSourceToToken(
      noKeyframesState,
      {
        instanceId: ROOT_INSTANCE_ID,
        styleSourceId: "root-local",
        name: "Root Theme",
      },
      { createId: () => "unused" }
    );
    expect(noKeyframesMutation.invalidatesNamespaces).toEqual([
      "styleSources",
      "styleSourceSelections",
    ]);
    expect(
      noKeyframesMutation.payload.some(
        (change) => change.namespace === "styles"
      )
    ).toBe(false);
  });

  test("updateStyleDeclarations CSS-string mode preserves shorthand var() in regular declarations and @keyframes stops", () => {
    const state = createStyleState({});
    const mutation = updateStyleDeclarations(
      state,
      {
        updates: [
          {
            instanceId: "box",
            css: "border: 1px solid var(--accent); padding: var(--space-md);",
          },
          {
            instanceId: ROOT_INSTANCE_ID,
            css: "@keyframes pulse { from { border: 1px solid var(--accent); } to { opacity: 1; } }",
          },
        ],
      },
      { createId: () => "generated" }
    );

    const next = applyBuilderPatchTransactions(state, [
      { id: "css-vars", payload: mutation.payload },
    ]).state;
    expect(next.styles?.get("box-local:base:borderTopColor:")?.value).toEqual({
      type: "var",
      value: "accent",
    });
    expect(next.styles?.get("box-local:base:paddingTop:")?.value).toEqual({
      type: "var",
      value: "space-md",
    });
    const pulseDecl = next.styles?.get("root-local:base:@keyframes pulse:");
    expect(pulseDecl?.value.type).toBe("keyframes");
    if (pulseDecl?.value.type === "keyframes") {
      expect(pulseDecl.value.value[0]?.styles["border-top-color"]).toEqual({
        type: "var",
        value: "accent",
      });
    }
  });

  test.each(["visible", "hidden"])(
    "keeps both visible and hidden keyframes when converting the %s root local to a token",
    (styleSourceId) => {
      const state = createStyleState();
      const ids = ["visible", "hidden"];
      state.styleSourceSelections.set(ROOT_INSTANCE_ID, {
        instanceId: ROOT_INSTANCE_ID,
        values: ids,
      });
      for (const id of ids) {
        state.styleSources.set(id, { type: "local", id });
        const decl: StyleDecl = {
          styleSourceId: id,
          breakpointId: "base",
          property: "@keyframes fade",
          value: {
            type: "keyframes",
            hidden: id === "hidden",
            value: [
              {
                offset: 1,
                styles: {
                  opacity: {
                    type: "unit",
                    unit: "number",
                    value: id === "hidden" ? 0 : 1,
                  },
                },
              },
            ],
          },
        };
        state.styles.set(getStyleDeclKey(decl), decl);
      }
      const { payload } = convertLocalStyleSourceToToken(
        state,
        { instanceId: ROOT_INSTANCE_ID, styleSourceId },
        { createId: () => "replacement" }
      );
      const next = applyBuilderPatchTransactions(state, [
        { id: "convert", payload },
      ]).state;
      const locals = next.styleSourceSelections
        ?.get(ROOT_INSTANCE_ID)
        ?.values.filter((id) => next.styleSources?.get(id)?.type === "local");
      expect(
        locals?.map(
          (id) => next.styles?.get(`${id}:base:@keyframes fade:`)?.value
        )
      ).toEqual([...state.styles.values()].map(({ value }) => value));
      expect(next.styles?.has(`${styleSourceId}:base:@keyframes fade:`)).toBe(
        false
      );
    }
  );

  test("convertLocalStyleSourceToToken preserves cascade precedence across multiple root local sources and protects keyframes even when called with a non-root instanceId", () => {
    const kfLow: StyleValue = {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.1 } },
        },
      ],
    };
    const kfHigh: StyleValue = {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.9 } },
        },
      ],
    };
    const declLow: StyleDecl = {
      styleSourceId: "root-local-1",
      breakpointId: "base",
      property: "@keyframes fadeIn",
      value: kfLow,
    };
    const declHigh: StyleDecl = {
      styleSourceId: "root-local-2",
      breakpointId: "base",
      property: "@keyframes fadeIn",
      value: kfHigh,
    };
    const multiRootState = createStyleState({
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
        [getStyleDeclKey(declLow), declLow],
        [getStyleDeclKey(declHigh), declHigh],
      ]),
    });

    // Converting the earlier/losing root local source must not overwrite the later winning keyframe.
    const convertFirst = convertLocalStyleSourceToToken(
      multiRootState,
      {
        instanceId: ROOT_INSTANCE_ID,
        styleSourceId: "root-local-1",
        name: "Root 1",
      },
      { createId: () => "unused" }
    );
    const afterFirst = applyBuilderPatchTransactions(multiRootState, [
      { id: "convert-first", payload: convertFirst.payload },
    ]).state;
    expect(afterFirst.styles?.has("root-local-1:base:@keyframes fadeIn:")).toBe(
      false
    );
    expect(
      afterFirst.styles?.get("root-local-2:base:@keyframes fadeIn:")?.value
    ).toEqual(kfHigh);

    // Converting the later/winning root local source replaces the earlier keyframe with op: "replace".
    const convertSecond = convertLocalStyleSourceToToken(
      multiRootState,
      {
        instanceId: ROOT_INSTANCE_ID,
        styleSourceId: "root-local-2",
        name: "Root 2",
      },
      { createId: () => "unused" }
    );
    const styleChange = convertSecond.payload.find(
      (change) => change.namespace === "styles"
    );
    expect(
      styleChange?.patches.some(
        (patch) =>
          patch.op === "replace" &&
          patch.path[0] === "root-local-1:base:@keyframes fadeIn:"
      )
    ).toBe(true);
    const afterSecond = applyBuilderPatchTransactions(multiRootState, [
      { id: "convert-second", payload: convertSecond.payload },
    ]).state;
    expect(
      afterSecond.styles?.get("root-local-1:base:@keyframes fadeIn:")?.value
    ).toEqual(kfHigh);

    // Calling with a non-root instanceId while targeting a root local source must not leave @keyframes on a token.
    const crossInstance = convertLocalStyleSourceToToken(
      multiRootState,
      {
        instanceId: "box",
        styleSourceId: "root-local-1",
        name: "Sneaky",
      },
      { createId: () => "preserved" }
    );
    const afterCross = applyBuilderPatchTransactions(multiRootState, [
      { id: "convert-cross", payload: crossInstance.payload },
    ]).state;
    expect(afterCross.styles?.has("root-local-1:base:@keyframes fadeIn:")).toBe(
      false
    );
  });

  test("convertLocalStyleSourceToToken preserves winning @keyframes across 3+ root local sources ([empty, v2, v3]) and prevents unattached sources from overwriting active root declarations", () => {
    const kfV2: StyleValue = {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.2 } },
        },
      ],
    };
    const kfV3: StyleValue = {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.9 } },
        },
      ],
    };
    const kfUnattached: StyleValue = {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.4 } },
        },
      ],
    };
    const declV2: StyleDecl = {
      styleSourceId: "root-local-2",
      breakpointId: "base",
      property: "@keyframes fadeIn",
      value: kfV2,
    };
    const declV3: StyleDecl = {
      styleSourceId: "root-local-3",
      breakpointId: "base",
      property: "@keyframes fadeIn",
      value: kfV3,
    };
    const threeRootState = createStyleState({
      styleSources: new Map([
        ["root-local-1", { type: "local", id: "root-local-1" }],
        ["root-local-2", { type: "local", id: "root-local-2" }],
        ["root-local-3", { type: "local", id: "root-local-3" }],
        ["unattached-local", { type: "local", id: "unattached-local" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          {
            instanceId: ROOT_INSTANCE_ID,
            values: ["root-local-1", "root-local-2", "root-local-3"],
          },
        ],
      ]),
      styles: new Map([
        [getStyleDeclKey(declV2), declV2],
        [getStyleDeclKey(declV3), declV3],
        [
          "unattached-local:base:@keyframes fadeIn:",
          {
            styleSourceId: "unattached-local",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: kfUnattached,
          },
        ],
        [
          "unattached-local:base:color:",
          {
            styleSourceId: "unattached-local",
            breakpointId: "base",
            property: "color",
            value: { type: "keyword", value: "red" },
          },
        ],
      ]),
    });

    // [empty, v2, v3] -> convert v3: v3 must remain the winning root local declaration
    const convertV3 = convertLocalStyleSourceToToken(
      threeRootState,
      {
        instanceId: ROOT_INSTANCE_ID,
        styleSourceId: "root-local-3",
        name: "Root 3",
      },
      { createId: () => "unused" }
    );
    const afterV3 = applyBuilderPatchTransactions(threeRootState, [
      { id: "convert-v3", payload: convertV3.payload },
    ]).state;
    expect(afterV3.styles?.has("root-local-3:base:@keyframes fadeIn:")).toBe(
      false
    );
    const remainingRootLocals = (
      afterV3.styleSourceSelections?.get(ROOT_INSTANCE_ID)?.values ?? []
    ).filter((id) => afterV3.styleSources?.get(id)?.type === "local");
    const winningFadeIn = [...remainingRootLocals]
      .reverse()
      .map((id) => afterV3.styles?.get(`${id}:base:@keyframes fadeIn:`))
      .find((decl) => decl !== undefined);
    expect(winningFadeIn?.value).toEqual(kfV3);
    expect(afterV3.styles?.has("root-local-1:base:@keyframes fadeIn:")).toBe(
      false
    );

    // Unattached local source converted on Global Root must strip its keyframes without overwriting active root declarations
    const convertUnattached = convertLocalStyleSourceToToken(
      threeRootState,
      {
        instanceId: ROOT_INSTANCE_ID,
        styleSourceId: "unattached-local",
        name: "Unattached",
      },
      { createId: () => "unused" }
    );
    const afterUnattached = applyBuilderPatchTransactions(threeRootState, [
      { id: "convert-unattached", payload: convertUnattached.payload },
    ]).state;
    expect(
      afterUnattached.styles?.has("unattached-local:base:@keyframes fadeIn:")
    ).toBe(false);
    expect(
      afterUnattached.styles?.get("unattached-local:base:color:")?.value
    ).toEqual({
      type: "keyword",
      value: "red",
    });
    expect(
      afterUnattached.styles?.get("root-local-2:base:@keyframes fadeIn:")?.value
    ).toEqual(kfV2);
    expect(
      afterUnattached.styles?.get("root-local-3:base:@keyframes fadeIn:")?.value
    ).toEqual(kfV3);
    expect(
      afterUnattached.styles?.has("root-local-1:base:@keyframes fadeIn:")
    ).toBe(false);

    // Converting an unattached local source when the active root local source already defines @keyframes fadeIn
    // must never overwrite the active root declaration.
    const singleActiveRootState = createStyleState({
      styleSources: new Map([
        ["root-local", { type: "local", id: "root-local" }],
        ["unattached-local", { type: "local", id: "unattached-local" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          {
            instanceId: ROOT_INSTANCE_ID,
            values: ["root-local"],
          },
        ],
      ]),
      styles: new Map([
        [
          "root-local:base:@keyframes fadeIn:",
          {
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: kfV3,
          },
        ],
        [
          "unattached-local:base:@keyframes fadeIn:",
          {
            styleSourceId: "unattached-local",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: kfUnattached,
          },
        ],
      ]),
    });
    const convertUnattachedOverSingle = convertLocalStyleSourceToToken(
      singleActiveRootState,
      {
        instanceId: ROOT_INSTANCE_ID,
        styleSourceId: "unattached-local",
        name: "Unattached",
      },
      { createId: () => "unused" }
    );
    const afterUnattachedOverSingle = applyBuilderPatchTransactions(
      singleActiveRootState,
      [
        {
          id: "convert-unattached-single",
          payload: convertUnattachedOverSingle.payload,
        },
      ]
    ).state;
    expect(
      afterUnattachedOverSingle.styles?.get(
        "root-local:base:@keyframes fadeIn:"
      )?.value
    ).toEqual(kfV3);
    expect(
      afterUnattachedOverSingle.styles?.has(
        "unattached-local:base:@keyframes fadeIn:"
      )
    ).toBe(false);

    // [v1, v2, empty] -> converting losing v1 must not promote v1 onto trailing empty root-local-3
    const trailingEmptyState = createStyleState({
      styleSources: new Map([
        ["root-local-1", { type: "local", id: "root-local-1" }],
        ["root-local-2", { type: "local", id: "root-local-2" }],
        ["root-local-3", { type: "local", id: "root-local-3" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          {
            instanceId: ROOT_INSTANCE_ID,
            values: ["root-local-1", "root-local-2", "root-local-3"],
          },
        ],
      ]),
      styles: new Map([
        [
          "root-local-1:base:@keyframes fadeIn:",
          {
            styleSourceId: "root-local-1",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: kfV2,
          },
        ],
        [
          "root-local-2:base:@keyframes fadeIn:",
          {
            styleSourceId: "root-local-2",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: kfV3,
          },
        ],
      ]),
    });
    const convertLosingFirst = convertLocalStyleSourceToToken(
      trailingEmptyState,
      {
        instanceId: ROOT_INSTANCE_ID,
        styleSourceId: "root-local-1",
        name: "Root 1",
      },
      { createId: () => "unused" }
    );
    const afterLosingFirst = applyBuilderPatchTransactions(trailingEmptyState, [
      { id: "convert-losing-first", payload: convertLosingFirst.payload },
    ]).state;
    expect(
      afterLosingFirst.styles?.has("root-local-1:base:@keyframes fadeIn:")
    ).toBe(false);
    expect(
      afterLosingFirst.styles?.get("root-local-2:base:@keyframes fadeIn:")
        ?.value
    ).toEqual(kfV3);
    expect(
      afterLosingFirst.styles?.has("root-local-3:base:@keyframes fadeIn:")
    ).toBe(false);
  });

  test("duplicateStyleSource strips legacy @keyframes from duplicated design tokens", () => {
    const legacyTokenKf: StyleDecl = {
      styleSourceId: "token-1",
      breakpointId: "base",
      property: "@keyframes legacyFade",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0 } },
          },
        ],
      },
    };
    const tokenColor: StyleDecl = {
      styleSourceId: "token-1",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "red" },
    };
    const state = createStyleState({
      styleSources: new Map([
        ["root-local", { type: "local", id: "root-local" }],
        ["box-local", { type: "local", id: "box-local" }],
        ["token-1", { type: "token", id: "token-1", name: "Card" }],
      ]),
      styleSourceSelections: new Map([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
        ["box", { instanceId: "box", values: ["token-1", "box-local"] }],
      ]),
      styles: new Map([
        [getStyleDeclKey(legacyTokenKf), legacyTokenKf],
        [getStyleDeclKey(tokenColor), tokenColor],
      ]),
    });
    const mutation = duplicateStyleSource(
      state,
      { instanceId: "box", styleSourceId: "token-1" },
      { createId: () => "token-2" }
    );
    const next = applyBuilderPatchTransactions(state, [
      { id: "dup", payload: mutation.payload },
    ]).state;
    expect(next.styles?.has("token-2:base:color:")).toBe(true);
    expect(next.styles?.has("token-2:base:@keyframes legacyFade:")).toBe(false);
  });

  test("convertLocalStyleSourceToToken strips legacy @keyframes from non-root local style sources without migrating to Global Root", () => {
    const legacyLocalKf: StyleDecl = {
      styleSourceId: "box-local",
      breakpointId: "base",
      property: "@keyframes legacyLocalFade",
      value: {
        type: "keyframes",
        value: [
          {
            offset: 0,
            styles: { opacity: { type: "unit", unit: "number", value: 0 } },
          },
          {
            offset: 1,
            styles: { opacity: { type: "unit", unit: "number", value: 1 } },
          },
        ],
      },
    };
    const boxColor: StyleDecl = {
      styleSourceId: "box-local",
      breakpointId: "base",
      property: "color",
      value: { type: "keyword", value: "blue" },
    };
    const state = createStyleState({
      styles: new Map([
        [getStyleDeclKey(legacyLocalKf), legacyLocalKf],
        [getStyleDeclKey(boxColor), boxColor],
      ]),
    });

    const mutation = convertLocalStyleSourceToToken(
      state,
      {
        instanceId: "box",
        styleSourceId: "box-local",
        name: "Box Token",
      },
      { createId: () => "unused-id" }
    );
    expect(mutation.invalidatesNamespaces).toEqual([
      "styles",
      "styleSources",
      "styleSourceSelections",
    ]);

    const next = applyBuilderPatchTransactions(state, [
      { id: "convert-non-root", payload: mutation.payload },
    ]).state;
    expect(next.styleSources?.get("box-local")).toEqual({
      type: "token",
      id: "box-local",
      name: "Box Token",
    });
    expect(next.styleSources?.has("unused-id")).toBe(false);
    expect(next.styleSourceSelections?.get(ROOT_INSTANCE_ID)?.values).toEqual([
      "root-local",
    ]);
    expect(next.styles?.get("box-local:base:color:")?.value).toEqual({
      type: "keyword",
      value: "blue",
    });
    expect(next.styles?.has("box-local:base:@keyframes legacyLocalFade:")).toBe(
      false
    );
    expect(
      next.styles?.has("root-local:base:@keyframes legacyLocalFade:")
    ).toBe(false);
  });

  test("updateStyleDeclarations CSS-string mode preserves same-rule, same-stop, gradient, and multi-var shorthands without corruption", () => {
    const state = createStyleState({});
    const mutation = updateStyleDeclarations(
      state,
      {
        updates: [
          {
            instanceId: "box",
            css: "--w: 2px; --c: red; border: var(--w) solid var(--c); background: linear-gradient(var(--a), var(--b)) no-repeat;",
          },
          {
            instanceId: ROOT_INSTANCE_ID,
            css: "@keyframes borderVars { from { --w: 2px; --c: red; border: var(--w) solid var(--c); } to { --c: red; border: 1px solid var(--c, var(--fallback)); } }",
          },
        ],
      },
      { createId: () => "generated" }
    );

    const next = applyBuilderPatchTransactions(state, [
      { id: "css-shorthand-vars", payload: mutation.payload },
    ]).state;
    expect(next.styles?.get("box-local:base:border:")?.value).toEqual({
      type: "unparsed",
      value: "var(--w) solid var(--c)",
    });
    expect(next.styles?.get("box-local:base:background:")?.value).toEqual({
      type: "unparsed",
      value: "linear-gradient(var(--a),var(--b)) no-repeat",
    });
    expect(next.styles?.has("box-local:base:backgroundImage:")).toBe(false);

    const kfDecl = next.styles?.get("root-local:base:@keyframes borderVars:");
    expect(kfDecl?.value.type).toBe("keyframes");
    if (kfDecl?.value.type === "keyframes") {
      const [fromStop, toStop] = kfDecl.value.value;
      expect(fromStop?.styles.border).toEqual({
        type: "unparsed",
        value: "var(--w) solid var(--c)",
      });
      expect(toStop?.styles["border-top-width"]).toEqual({
        type: "unit",
        value: 1,
        unit: "px",
      });
      expect(toStop?.styles["border-top-style"]).toEqual({
        type: "keyword",
        value: "solid",
      });
      expect(toStop?.styles["border-top-color"]).toEqual({
        type: "var",
        value: "c",
        fallback: { type: "unparsed", value: "var(--fallback)" },
      });

      const sheet = createRegularStyleSheet();
      sheet.addMediaRule("base");
      const rule = sheet.addNestingRule(".box");
      for (const decl of next.styles?.values() ?? []) {
        if (decl.styleSourceId === "box-local") {
          rule.setDeclaration({
            breakpoint: decl.breakpointId,
            selector: decl.state ?? "",
            property: decl.property,
            value: decl.value,
          });
        }
      }
      sheet.setKeyframesRule(
        "kf-border-vars",
        "borderVars",
        kfDecl.value,
        "base"
      );
      const cssText = sheet.cssText;
      expect(cssText).toContain("border: var(--w) solid var(--c)");
      expect(cssText).toContain(
        "background: linear-gradient(var(--a),var(--b)) no-repeat"
      );
      expect(cssText).toContain("@keyframes borderVars");
    }

    // External multi-var shorthand stays preserved as raw shorthand instead of erroring
    const externalMutation = updateStyleDeclarations(
      state,
      {
        updates: [
          {
            instanceId: "box",
            css: "border: var(--w) solid var(--c);",
          },
        ],
      },
      { createId: () => "generated" }
    );
    const externalNext = applyBuilderPatchTransactions(state, [
      { id: "css-external-vars", payload: externalMutation.payload },
    ]).state;
    expect(externalNext.styles?.get("box-local:base:border:")?.value).toEqual({
      type: "unparsed",
      value: "var(--w) solid var(--c)",
    });
  });

  test("allows deleting declarations from implicit unsaved Tag sources as a clean no-op", () => {
    const breakpoints = new Map<string, Breakpoint>([
      ["base", { id: "base", label: "Base" }],
    ]);
    const instances = new Map<string, Instance>([
      [
        ROOT_INSTANCE_ID,
        {
          type: "instance",
          id: ROOT_INSTANCE_ID,
          component: "ws:root",
          children: [],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          tag: "div",
          children: [],
        },
      ],
    ]);
    const styleSources = new Map<string, StyleSource>([
      ["box-local", { type: "local", id: "box-local" }],
    ]);
    const styleSourceSelections = new Map<string, StyleSourceSelection>([
      ["box", { instanceId: "box", values: ["box-local"] }],
    ]);
    const state = {
      breakpoints,
      instances,
      styleSources,
      styleSourceSelections,
      styles: new Map<string, StyleDecl>(),
      props: new Map<string, Prop>(),
    };

    const unsavedTagDelete = deleteSelectedStyleDeclarations(state, {
      deletions: [
        {
          instanceId: "box",
          styleSourceId: getTagStyleId("div"),
          breakpoint: "base",
          property: "color",
        },
      ],
    });
    expect(unsavedTagDelete.result.styleKeys).toEqual([]);
    expect(unsavedTagDelete.payload).toEqual([]);
  });

  test("rejects attaching a :root local style source to a non-root instance and requires exclusive :root ownership for @keyframes in updateSelectedStyleDeclarations", () => {
    const breakpoints = new Map<string, Breakpoint>([
      ["base", { id: "base", label: "Base" }],
    ]);
    const instances = new Map<string, Instance>([
      [
        ROOT_INSTANCE_ID,
        {
          type: "instance",
          id: ROOT_INSTANCE_ID,
          component: "ws:root",
          children: [],
        },
      ],
      [
        "box",
        {
          type: "instance",
          id: "box",
          component: "Box",
          tag: "div",
          children: [],
        },
      ],
    ]);
    const fadeKeyframesValue: StyleValue = {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    };
    const exclusiveRootState = {
      breakpoints,
      instances,
      styleSources: new Map<string, StyleSource>([
        ["root-local", { type: "local", id: "root-local" }],
        ["box-local", { type: "local", id: "box-local" }],
      ]),
      styleSourceSelections: new Map<string, StyleSourceSelection>([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
        ["box", { instanceId: "box", values: ["box-local"] }],
      ]),
      styles: new Map<string, StyleDecl>([
        [
          "root-local:base:@keyframes fade:",
          {
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes fade",
            value: fadeKeyframesValue,
          },
        ],
      ]),
    };

    // Must not attach :root's local style source to a non-root instance.
    expect(() =>
      updateSelectedStyleDeclarations(exclusiveRootState, {
        updates: [
          {
            instanceId: "box",
            styleSourceId: "root-local",
            breakpoint: "base",
            property: "color",
            value: { type: "keyword", value: "red" },
          },
        ],
      })
    ).toThrow(/belongs to another instance/i);

    // Must not write @keyframes into a :root local source that is also selected on a non-root instance.
    const sharedRootState = {
      ...exclusiveRootState,
      styleSourceSelections: new Map<string, StyleSourceSelection>([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
        ["box", { instanceId: "box", values: ["box-local", "root-local"] }],
      ]),
    };
    expect(() =>
      updateSelectedStyleDeclarations(sharedRootState, {
        updates: [
          {
            instanceId: ROOT_INSTANCE_ID,
            styleSourceId: "root-local",
            breakpoint: "base",
            property: "@keyframes spin",
            value: fadeKeyframesValue,
          },
        ],
      })
    ).toThrow();

    // updateStyleDeclarations (structured and CSS-string) must also reject @keyframes on a shared :root local source
    expect(() =>
      updateStyleDeclarations(
        sharedRootState,
        styleUpdateDeclarationsInput.parse({
          updates: [
            {
              instanceId: ROOT_INSTANCE_ID,
              breakpoint: "base",
              property: "@keyframes spin",
              value: fadeKeyframesValue,
            },
          ],
        }),
        { createId: () => "unused" }
      )
    ).toThrow(/Global keyframes can only be defined on Global Root/);

    expect(() =>
      updateStyleDeclarations(
        sharedRootState,
        styleUpdateDeclarationsInput.parse({
          updates: [
            {
              instanceId: ROOT_INSTANCE_ID,
              css: "@keyframes spin { from { opacity: 0; } to { opacity: 1; } }",
            },
          ],
        }),
        { createId: () => "unused" }
      )
    ).toThrow(/Global keyframes can only be defined on Global Root/);

    // replaceStyleValues must not modify @keyframes on a :root local source shared with a non-root instance
    const replaced = replaceStyleValues(sharedRootState, {
      property: "@keyframes fade",
      fromValue: fadeKeyframesValue,
      toValue: {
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
    });
    expect(replaced.result.styleKeys).toEqual([]);

    // convertLocalStyleSourceToToken must create a fresh exclusive :root local source when the only remaining :root local source is shared with a non-root instance
    const sharedRemainingState = {
      ...exclusiveRootState,
      styleSources: new Map<string, StyleSource>([
        ["shared-local", { type: "local", id: "shared-local" }],
        ["root-local", { type: "local", id: "root-local" }],
        ["box-local", { type: "local", id: "box-local" }],
      ]),
      styleSourceSelections: new Map<string, StyleSourceSelection>([
        [
          ROOT_INSTANCE_ID,
          {
            instanceId: ROOT_INSTANCE_ID,
            values: ["shared-local", "root-local"],
          },
        ],
        ["box", { instanceId: "box", values: ["box-local", "shared-local"] }],
      ]),
    };
    const converted = convertLocalStyleSourceToToken(
      sharedRemainingState,
      {
        instanceId: ROOT_INSTANCE_ID,
        styleSourceId: "root-local",
        name: "Converted Root",
      },
      { createId: () => "fresh-root-local" }
    );
    const afterConvert = applyBuilderPatchTransactions(sharedRemainingState, [
      { id: "convert", payload: converted.payload },
    ]).state as typeof sharedRemainingState;
    expect(afterConvert.styles.has("shared-local:base:@keyframes fade:")).toBe(
      false
    );
    expect(
      afterConvert.styles.get("fresh-root-local:base:@keyframes fade:")?.value
    ).toEqual(fadeKeyframesValue);
  });

  test("updateStyleDeclarations targets winning last local source and deleteStyleDeclarations removes declarations across all local sources on :root", () => {
    const kf1: StyleDecl["value"] = {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.1 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    };
    const kf2: StyleDecl["value"] = {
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
    };
    const kf3: StyleDecl["value"] = {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0.3 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    };
    const state = {
      ...createStyleState(),
      styleSources: new Map<string, StyleSource>([
        ["root-local-1", { type: "local", id: "root-local-1" }],
        ["root-local-2", { type: "local", id: "root-local-2" }],
      ]),
      styleSourceSelections: new Map<string, StyleSourceSelection>([
        [
          ROOT_INSTANCE_ID,
          {
            instanceId: ROOT_INSTANCE_ID,
            values: ["root-local-1", "root-local-2"],
          },
        ],
      ]),
      styles: new Map<string, StyleDecl>([
        [
          "root-local-1:base:@keyframes fadeIn:",
          {
            styleSourceId: "root-local-1",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: kf1,
          },
        ],
        [
          "root-local-2:base:@keyframes fadeIn:",
          {
            styleSourceId: "root-local-2",
            breakpointId: "base",
            property: "@keyframes fadeIn",
            value: kf2,
          },
        ],
      ]),
    };

    // Updating writes to root-local-2 (last/winning local source)
    const updatedMutation = updateStyleDeclarations(
      state,
      styleUpdateDeclarationsInput.parse({
        updates: [
          {
            instanceId: ROOT_INSTANCE_ID,
            breakpoint: "base",
            property: "@keyframes fadeIn",
            value: kf3,
          },
        ],
      }),
      { createId: () => "unused" }
    );
    expect(updatedMutation.result.styleKeys).toEqual([
      "root-local-2:base:@keyframes fadeIn:",
    ]);

    // Deleting removes @keyframes fadeIn from BOTH root-local-1 and root-local-2 so nothing resurfaces
    const deletedMutation = deleteStyleDeclarations(state, {
      deletions: [
        {
          instanceId: ROOT_INSTANCE_ID,
          breakpoint: "base",
          property: "@keyframes fadeIn",
        },
      ],
    });
    expect(deletedMutation.result.styleKeys).toEqual(
      expect.arrayContaining([
        "root-local-1:base:@keyframes fadeIn:",
        "root-local-2:base:@keyframes fadeIn:",
      ])
    );
    expect(deletedMutation.result.styleKeys).toHaveLength(2);
  });

  test("listGlobalKeyframes resolves breakpoint cascade, orphan filtering, hidden state, and project-wide usages across local, token, and tag styles", () => {
    const breakpoints = new Map<string, Breakpoint>([
      ["base", { id: "base", label: "Base" }],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
      ["desktop", { id: "desktop", label: "Desktop", minWidth: 1280 }],
      [
        "reduced",
        {
          id: "reduced",
          label: "Reduced motion",
          condition: "prefers-reduced-motion:reduce",
        },
      ],
    ]);
    const kf = (fromOpacity: number, hidden?: boolean): StyleValue => ({
      type: "keyframes",
      ...(hidden === true ? { hidden: true } : {}),
      value: [
        {
          offset: 0,
          styles: {
            opacity: { type: "unit", unit: "number", value: fromOpacity },
          },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    });
    const state = {
      breakpoints,
      instances: new Map<string, Instance>([
        [
          "body",
          {
            type: "instance",
            id: "body",
            component: "Body",
            children: [
              { type: "id", value: "local-box" },
              { type: "id", value: "token-box" },
              { type: "id", value: "tag-heading" },
            ],
          },
        ],
        [
          "local-box",
          { type: "instance", id: "local-box", component: "Box", children: [] },
        ],
        [
          "token-box",
          { type: "instance", id: "token-box", component: "Box", children: [] },
        ],
        [
          "tag-heading",
          {
            type: "instance",
            id: "tag-heading",
            component: "Heading",
            tag: "h1",
            children: [],
          },
        ],
      ]),
      props: new Map<string, Prop>(),
      styleSources: new Map<string, StyleSource>([
        ["root-local", { type: "local", id: "root-local" }],
        ["local-src", { type: "local", id: "local-src" }],
        ["token-src", { type: "token", id: "token-src", name: "Animated" }],
        ["tag-style:h1", { type: "tag", id: "tag-style:h1", tag: "h1" }],
      ]),
      styleSourceSelections: new Map<string, StyleSourceSelection>([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
        ["local-box", { instanceId: "local-box", values: ["local-src"] }],
        ["token-box", { instanceId: "token-box", values: ["token-src"] }],
      ]),
      styles: new Map<string, StyleDecl>([
        [
          "root-local:base:@keyframes fade:",
          {
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes fade",
            value: kf(0),
          },
        ],
        [
          "root-local:mobile:@keyframes fade:",
          {
            styleSourceId: "root-local",
            breakpointId: "mobile",
            property: "@keyframes fade",
            value: kf(0.25, true),
          },
        ],
        [
          "root-local:mobile:@keyframes mobile-only:",
          {
            styleSourceId: "root-local",
            breakpointId: "mobile",
            property: "@keyframes mobile-only",
            value: kf(0.5),
          },
        ],
        [
          "root-local:reduced:@keyframes reduced-only:",
          {
            styleSourceId: "root-local",
            breakpointId: "reduced",
            property: "@keyframes reduced-only",
            value: kf(0.8),
          },
        ],
        [
          "root-local:orphan-bp:@keyframes orphan-kf:",
          {
            styleSourceId: "root-local",
            breakpointId: "orphan-bp",
            property: "@keyframes orphan-kf",
            value: kf(0),
          },
        ],
        [
          "local-src:base:animationName:",
          {
            styleSourceId: "local-src",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "fade" },
          },
        ],
        [
          "token-src:base:animation:",
          {
            styleSourceId: "token-src",
            breakpointId: "base",
            property: "animation" as StyleProperty,
            value: { type: "unparsed", value: "fade 300ms ease-out" },
          },
        ],
        [
          "tag-style:h1:base:animationName:",
          {
            styleSourceId: "tag-style:h1",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "fade" },
          },
        ],
      ]),
    };

    // Orphan breakpoints are excluded even when listing all breakpoints
    const all = listGlobalKeyframes(state);
    expect(
      all.keyframes.map((item) => `${item.name}@${item.breakpoint}`)
    ).toEqual([
      "fade@base",
      "fade@mobile",
      "mobile-only@mobile",
      "reduced-only@reduced",
    ]);

    // Desktop cascade sees base fade (not mobile-only, not reduced-only) and resolves local+token+tag usages
    const desktop = listGlobalKeyframes(state, {
      breakpoint: "desktop",
      withUsage: true,
      verbose: true,
    });
    expect(desktop.keyframes).toHaveLength(1);
    expect(desktop.keyframes[0]).toMatchObject({
      name: "fade",
      breakpoint: "base",
      hidden: false,
      stopCount: 2,
      value: kf(0),
      usage: {
        count: 3,
        styleSourceIds: expect.arrayContaining([
          "local-src",
          "token-src",
          "tag-style:h1",
        ]),
        instanceIds: expect.arrayContaining([
          "local-box",
          "token-box",
          "tag-heading",
        ]),
      },
    });

    // Mobile cascade sees mobile's hidden fade override + mobile-only (not reduced-only)
    const mobile = listGlobalKeyframes(state, { breakpoint: "mobile" });
    expect(
      mobile.keyframes.map((item) => [item.name, item.breakpoint, item.hidden])
    ).toEqual([
      ["fade", "mobile", true],
      ["mobile-only", "mobile", false],
    ]);
    // With includeHidden: false, hidden mobile override is filtered before cascade so visible base fallback remains listed
    const mobileVisible = listGlobalKeyframes(state, {
      breakpoint: "mobile",
      includeHidden: false,
    });
    expect(
      mobileVisible.keyframes.map((item) => [
        item.name,
        item.breakpoint,
        item.hidden,
      ])
    ).toEqual([
      ["fade", "base", false],
      ["mobile-only", "mobile", false],
    ]);

    // Reduced-motion condition breakpoint sees base fade + reduced-only (not mobile-only)
    const reduced = listGlobalKeyframes(state, { breakpoint: "reduced" });
    expect(
      reduced.keyframes.map((item) => [item.name, item.breakpoint])
    ).toEqual([
      ["fade", "base"],
      ["reduced-only", "reduced"],
    ]);
  });

  test("listGlobalKeyframes cascade tie-breaking matches Builder $matchingBreakpoints for equivalent normalized conditions and equal-rank width ranges", () => {
    const kf = (fromOpacity: number): StyleValue => ({
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: {
            opacity: { type: "unit", unit: "number", value: fromOpacity },
          },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    });
    const breakpoints = new Map<string, Breakpoint>([
      ["base", { id: "base", label: "Base" }],
      [
        "cond-parens",
        {
          id: "cond-parens",
          label: "Reduced A",
          condition: "(prefers-reduced-motion: reduce)",
        },
      ],
      [
        "cond-plain",
        {
          id: "cond-plain",
          label: "Reduced B",
          condition: "prefers-reduced-motion:reduce",
        },
      ],
      [
        "range-a",
        { id: "range-a", label: "Range A", minWidth: 500, maxWidth: 900 },
      ],
      [
        "range-b",
        { id: "range-b", label: "Range B", minWidth: 500, maxWidth: 900 },
      ],
    ]);
    const state = {
      breakpoints,
      instances: new Map<string, Instance>(),
      props: new Map<string, Prop>(),
      styleSources: new Map<string, StyleSource>([
        ["root-local", { type: "local", id: "root-local" }],
      ]),
      styleSourceSelections: new Map<string, StyleSourceSelection>([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
      ]),
      styles: new Map<string, StyleDecl>([
        [
          "root-local:cond-parens:@keyframes pulse:",
          {
            styleSourceId: "root-local",
            breakpointId: "cond-parens",
            property: "@keyframes pulse",
            value: kf(0.2),
          },
        ],
        [
          "root-local:cond-plain:@keyframes pulse:",
          {
            styleSourceId: "root-local",
            breakpointId: "cond-plain",
            property: "@keyframes pulse",
            value: kf(0.8),
          },
        ],
        [
          "root-local:range-a:@keyframes slide:",
          {
            styleSourceId: "root-local",
            breakpointId: "range-a",
            property: "@keyframes slide",
            value: kf(0.1),
          },
        ],
        [
          "root-local:range-b:@keyframes slide:",
          {
            styleSourceId: "root-local",
            breakpointId: "range-b",
            property: "@keyframes slide",
            value: kf(0.9),
          },
        ],
      ]),
    };

    // Selecting earlier equal-condition breakpoint keeps exact target (later cond-plain does not override)
    const condA = listGlobalKeyframes(state, {
      breakpoint: "cond-parens",
      verbose: true,
    });
    expect(condA.keyframes).toHaveLength(1);
    expect(condA.keyframes[0]).toMatchObject({
      name: "pulse",
      breakpoint: "cond-parens",
      value: kf(0.2),
    });

    // Selecting later equal-condition breakpoint picks cond-plain
    const condB = listGlobalKeyframes(state, {
      breakpoint: "cond-plain",
      verbose: true,
    });
    expect(condB.keyframes[0]).toMatchObject({
      name: "pulse",
      breakpoint: "cond-plain",
      value: kf(0.8),
    });

    // Equal-rank width ranges: exact target range-a wins over later range-b, and range-b wins when selected
    const rangeA = listGlobalKeyframes(state, {
      breakpoint: "range-a",
      verbose: true,
    });
    expect(rangeA.keyframes[0]).toMatchObject({
      name: "slide",
      breakpoint: "range-a",
      value: kf(0.1),
    });
    const rangeB = listGlobalKeyframes(state, {
      breakpoint: "range-b",
      verbose: true,
    });
    expect(rangeB.keyframes[0]).toMatchObject({
      name: "slide",
      breakpoint: "range-b",
      value: kf(0.9),
    });
  });

  test("deleteGlobalKeyframes supports breakpoint-scoped guarded deletion while preserving all-breakpoint deletion", () => {
    const breakpoints = new Map<string, Breakpoint>([
      ["base", { id: "base", label: "Base" }],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
    ]);
    const kf = (fromOpacity: number, hidden?: boolean): StyleValue => ({
      type: "keyframes",
      ...(hidden === true ? { hidden: true } : {}),
      value: [
        {
          offset: 0,
          styles: {
            opacity: { type: "unit", unit: "number", value: fromOpacity },
          },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    });
    const makeState = (baseHidden = false) => ({
      breakpoints,
      styleSources: new Map<string, StyleSource>([
        ["root-local", { type: "local", id: "root-local" }],
        ["card-local", { type: "local", id: "card-local" }],
      ]),
      styleSourceSelections: new Map<string, StyleSourceSelection>([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
        ["card", { instanceId: "card", values: ["card-local"] }],
      ]),
      styles: new Map<string, StyleDecl>([
        [
          "root-local:base:@keyframes fade:",
          {
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes fade",
            value: kf(0, baseHidden),
          },
        ],
        [
          "root-local:mobile:@keyframes fade:",
          {
            styleSourceId: "root-local",
            breakpointId: "mobile",
            property: "@keyframes fade",
            value: kf(0.4),
          },
        ],
        [
          "card-local:base:animationName:",
          {
            styleSourceId: "card-local",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "fade" },
          },
        ],
      ]),
    });

    // Deleting mobile override succeeds without force because non-hidden base fallback applies
    const mobileDelete = deleteGlobalKeyframes(makeState(false), {
      names: ["fade"],
      breakpoint: "mobile",
    });
    expect(mobileDelete.result.styleKeys).toEqual([
      "root-local:mobile:@keyframes fade:",
    ]);
    expect(mobileDelete.result.references).toEqual([]);

    // Deleting mobile override when base is hidden has no visible fallback -> throws CONFLICT unless force: true
    expect(() =>
      deleteGlobalKeyframes(makeState(true), {
        names: ["fade"],
        breakpoint: "mobile",
      })
    ).toThrow(/referenced by 1 animation styles/);

    const forcedMobileDelete = deleteGlobalKeyframes(makeState(true), {
      names: ["fade"],
      breakpoint: "mobile",
      force: true,
    });
    expect(forcedMobileDelete.result.styleKeys).toEqual([
      "root-local:mobile:@keyframes fade:",
    ]);
    expect(forcedMobileDelete.result.references).toEqual([
      { name: "fade", count: 1 },
    ]);

    // Deleting base itself has no fallback -> throws CONFLICT
    expect(() =>
      deleteGlobalKeyframes(makeState(false), {
        names: ["fade"],
        breakpoint: "base",
      })
    ).toThrow(/referenced by 1 animation styles/);

    // Omitting breakpoint preserves all-breakpoint delete behavior
    const allBreakpointsDelete = deleteGlobalKeyframes(makeState(false), {
      names: ["fade"],
      force: true,
    });
    expect(allBreakpointsDelete.result.styleKeys).toEqual([
      "root-local:base:@keyframes fade:",
      "root-local:mobile:@keyframes fade:",
    ]);
  });

  test("getStyleDeclarations keeps Global Root with pagePath filter and surfaces hidden and hasHiddenLayers flags while updateStyleDeclarations preserves them", () => {
    const breakpoints = new Map<string, Breakpoint>([
      ["base", { id: "base", label: "Base" }],
    ]);
    const pages = {
      homePageId: "home",
      rootFolderId: "root",
      pages: new Map([
        [
          "home",
          {
            id: "home",
            name: "Home",
            path: "",
            title: "Home",
            meta: {},
            rootInstanceId: "body",
          },
        ],
      ]),
      folders: new Map([
        [
          "root",
          {
            id: "root",
            name: "Root",
            slug: "",
            children: ["home"],
          },
        ],
      ]),
    };
    const instances = new Map<string, Instance>([
      [
        "body",
        {
          type: "instance",
          id: "body",
          component: "Body",
          children: [{ type: "id", value: "card" }],
        },
      ],
      [
        "card",
        { type: "instance", id: "card", component: "Box", children: [] },
      ],
    ]);
    const styleSources = new Map<string, StyleSource>([
      ["root-local", { type: "local", id: "root-local" }],
      ["card-local", { type: "local", id: "card-local" }],
    ]);
    const styleSourceSelections = new Map<string, StyleSourceSelection>([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
      ["card", { instanceId: "card", values: ["card-local"] }],
    ]);
    const hiddenKf: StyleValue = {
      type: "keyframes",
      hidden: true,
      value: [
        {
          offset: 0,
          styles: { opacity: { type: "unit", unit: "number", value: 0 } },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    };
    const layeredAnimName: StyleValue = {
      type: "layers",
      value: [
        { type: "unparsed", value: "fade", hidden: true },
        { type: "unparsed", value: "slide" },
      ],
    };
    const state = {
      pages,
      instances,
      breakpoints,
      styleSources,
      styleSourceSelections,
      styles: new Map<string, StyleDecl>(),
    };

    const updateMutation = updateStyleDeclarations(
      state,
      styleUpdateDeclarationsInput.parse({
        updates: [
          {
            instanceId: ROOT_INSTANCE_ID,
            breakpoint: "base",
            property: "@keyframes fade",
            value: hiddenKf,
          },
          {
            instanceId: "card",
            breakpoint: "base",
            property: "animationName",
            value: layeredAnimName,
          },
          {
            instanceId: "card",
            breakpoint: "base",
            property: "animation",
            value: {
              type: "unparsed",
              value: "slide 200ms linear",
              hidden: true,
            },
          },
        ],
      }),
      { createId: () => "unused" }
    );
    for (const change of updateMutation.payload) {
      if (change.namespace !== "styles") {
        continue;
      }
      for (const patch of change.patches) {
        if (patch.op === "add" || patch.op === "replace") {
          state.styles.set(String(patch.path[0]), patch.value as StyleDecl);
        }
      }
    }

    // Re-apply layered animationName after shorthand expansion to check per-layer hidden flag
    state.styles.set("card-local:base:animationName:", {
      styleSourceId: "card-local",
      breakpointId: "base",
      property: "animationName",
      value: layeredAnimName,
    });
    expect(
      state.styles.get("card-local:base:animationDuration:")?.value.hidden
    ).toBe(true);

    // Page-only get-styles excludes :root; explicit instanceIds: [":root"] includes it
    const pageOnly = getStyleDeclarations(state, { pagePath: "/" });
    expect(
      pageOnly.declarations.some((decl) => decl.instanceId === ROOT_INSTANCE_ID)
    ).toBe(false);
    expect(
      pageOnly.declarations.find((decl) => decl.property === "animationName")
    ).toMatchObject({
      instanceId: "card",
      hasHiddenLayers: true,
    });

    // Compact get-styles with pagePath + explicit :root reads :root and surfaces hidden + hasHiddenLayers
    const compact = getStyleDeclarations(state, {
      pagePath: "/",
      instanceIds: [ROOT_INSTANCE_ID, "card"],
    });
    expect(
      compact.declarations.find((decl) => decl.property === "@keyframes fade")
    ).toMatchObject({
      instanceId: ROOT_INSTANCE_ID,
      hidden: true,
    });
    expect(
      compact.declarations.find((decl) => decl.property === "animationName")
    ).toMatchObject({
      instanceId: "card",
      hasHiddenLayers: true,
    });

    const rootOnlyWithPagePath = getStyleDeclarations(state, {
      pagePath: "/",
      instanceIds: [ROOT_INSTANCE_ID],
      propertyFilter: "@keyframes ",
      verbose: true,
    });
    expect(rootOnlyWithPagePath.declarations).toHaveLength(1);
    const rootDecl = rootOnlyWithPagePath.declarations[0];
    expect("value" in rootDecl ? rootDecl.value : undefined).toEqual(hiddenKf);
  });

  test("updateStyleDeclarations preserves hidden metadata and shorthand validity across layers, var(), outer hidden, single-valued outputs, and nested values", () => {
    const breakpoints = new Map<string, Breakpoint>([
      ["base", { id: "base", label: "Base" }],
    ]);
    const makeState = () => ({
      instances: new Map<string, Instance>([
        [
          "card",
          { type: "instance", id: "card", component: "Box", children: [] },
        ],
      ]),
      breakpoints,
      styleSources: new Map<string, StyleSource>([
        ["card-local", { type: "local", id: "card-local" }],
      ]),
      styleSourceSelections: new Map<string, StyleSourceSelection>([
        ["card", { instanceId: "card", values: ["card-local"] }],
      ]),
      styles: new Map<string, StyleDecl>(),
    });
    const applyStyle = (
      state: ReturnType<typeof makeState>,
      property: string,
      value: StyleValue
    ) => {
      const mutation = updateStyleDeclarations(
        state,
        styleUpdateDeclarationsInput.parse({
          updates: [
            {
              instanceId: "card",
              breakpoint: "base",
              property,
              value,
            },
          ],
        }),
        { createId: () => "unused" }
      );
      for (const change of mutation.payload) {
        if (change.namespace !== "styles") {
          continue;
        }
        for (const patch of change.patches) {
          if (patch.op === "add" || patch.op === "replace") {
            state.styles.set(String(patch.path[0]), patch.value as StyleDecl);
          }
        }
      }
      return state;
    };

    // 1. Mixed hidden + visible layers in animation shorthand retain valid unexpanded shorthand
    // without losing per-layer hidden metadata or creating conflicting longhands
    const mixedAnimation: StyleValue = {
      type: "layers",
      value: [
        { type: "unparsed", value: "fade 1s ease-in", hidden: true },
        { type: "unparsed", value: "slide 2s linear" },
      ],
    };
    const mixedState = applyStyle(makeState(), "animation", mixedAnimation);
    expect(Array.from(mixedState.styles.keys())).toEqual([
      "card-local:base:animation:",
    ]);
    const storedMixedAnimation = mixedState.styles.get(
      "card-local:base:animation:"
    )?.value;
    expect(storedMixedAnimation).toEqual(mixedAnimation);
    expect(toValue(storedMixedAnimation)).toBe("slide 2s linear");
    expect(hasActiveAnimationValue(storedMixedAnimation!)).toBe(true);
    expect(
      getInstanceReducedMotionStates({
        index: buildReducedMotionIndex({
          breakpoints: mixedState.breakpoints.values(),
          styles: mixedState.styles.values(),
          styleSources: mixedState.styleSources.values(),
          styleSourceSelections: mixedState.styleSourceSelections.values(),
        }),
        styleSourceIds: ["card-local"],
      })
    ).toEqual([""]);

    // 1b. Layered shorthands whose expanded longhands are all matching layers (e.g. transition)
    // keep visible mixed-layer flags intact and propagate outer hidden to every layer item
    const visibleMixedTransitionState = applyStyle(makeState(), "transition", {
      type: "layers",
      value: [
        { type: "unparsed", value: "opacity 1s ease-in", hidden: true },
        { type: "unparsed", value: "transform 2s linear" },
      ],
    });
    expect(
      visibleMixedTransitionState.styles.get(
        "card-local:base:transitionProperty:"
      )?.value
    ).toEqual({
      type: "layers",
      value: [
        { type: "unparsed", value: "opacity", hidden: true },
        { type: "unparsed", value: "transform" },
      ],
    });
    expect(
      toValue(
        visibleMixedTransitionState.styles.get(
          "card-local:base:transitionProperty:"
        )?.value
      )
    ).toBe("transform");
    expect(
      visibleMixedTransitionState.styles.get(
        "card-local:base:transitionDuration:"
      )?.value
    ).toEqual({
      type: "layers",
      value: [
        { type: "unit", value: 1, unit: "s", hidden: true },
        { type: "unit", value: 2, unit: "s" },
      ],
    });
    expect(
      toValue(
        visibleMixedTransitionState.styles.get(
          "card-local:base:transitionDuration:"
        )?.value
      )
    ).toBe("2s");

    const outerHiddenTransitionState = applyStyle(makeState(), "transition", {
      type: "layers",
      hidden: true,
      value: [
        { type: "unparsed", value: "opacity 1s ease-in", hidden: true },
        { type: "unparsed", value: "transform 2s linear" },
      ],
    });
    expect(
      outerHiddenTransitionState.styles.get(
        "card-local:base:transitionProperty:"
      )?.value
    ).toEqual({
      type: "layers",
      hidden: true,
      value: [
        { type: "unparsed", value: "opacity", hidden: true },
        { type: "unparsed", value: "transform", hidden: true },
      ],
    });
    expect(
      toValue(
        outerHiddenTransitionState.styles.get(
          "card-local:base:transitionProperty:"
        )?.value
      )
    ).toBe("none");
    expect(
      outerHiddenTransitionState.styles.get(
        "card-local:base:transitionDuration:"
      )?.value
    ).toEqual({
      type: "layers",
      hidden: true,
      value: [
        { type: "unit", value: 1, unit: "s", hidden: true },
        { type: "unit", value: 2, unit: "s", hidden: true },
      ],
    });
    expect(
      toValue(
        outerHiddenTransitionState.styles.get(
          "card-local:base:transitionDuration:"
        )?.value
      )
    ).toBe("none");

    // 1c. Top-level hidden non-layers shorthands propagate hidden:true to every
    // expanded declaration and every expanded layer item (as well as outer hidden)
    const hiddenMultiLayerTransitionState = applyStyle(
      makeState(),
      "transition",
      {
        type: "unparsed",
        value: "opacity 1s, transform 2s",
        hidden: true,
      }
    );
    expect(
      hiddenMultiLayerTransitionState.styles.get(
        "card-local:base:transitionProperty:"
      )?.value
    ).toEqual({
      type: "layers",
      hidden: true,
      value: [
        { type: "unparsed", value: "opacity", hidden: true },
        { type: "unparsed", value: "transform", hidden: true },
      ],
    });
    expect(
      hiddenMultiLayerTransitionState.styles.get(
        "card-local:base:transitionDuration:"
      )?.value
    ).toEqual({
      type: "layers",
      hidden: true,
      value: [
        { type: "unit", value: 1, unit: "s", hidden: true },
        { type: "unit", value: 2, unit: "s", hidden: true },
      ],
    });
    const layeredTransitionDecls = Array.from(
      hiddenMultiLayerTransitionState.styles.values()
    ).filter((styleDecl) => styleDecl.value.type === "layers");
    expect(layeredTransitionDecls.length).toBeGreaterThan(0);
    for (const styleDecl of layeredTransitionDecls) {
      expect(styleDecl.value.hidden).toBe(true);
      if (styleDecl.value.type === "layers") {
        expect(styleDecl.value.value.length).toBe(2);
        expect(
          styleDecl.value.value.every((item) => item.hidden === true)
        ).toBe(true);
      }
      expect(toValue(styleDecl.value)).toBe("none");
    }

    const hiddenMultiLayerAnimationState = applyStyle(
      makeState(),
      "animation",
      {
        type: "unparsed",
        value: "fade 1s, slide 2s",
        hidden: true,
      }
    );
    const expandedAnimName = hiddenMultiLayerAnimationState.styles.get(
      "card-local:base:animationName:"
    )?.value;
    const expandedAnimDuration = hiddenMultiLayerAnimationState.styles.get(
      "card-local:base:animationDuration:"
    )?.value;
    expect(expandedAnimName).toEqual({
      type: "unparsed",
      value: "fade,slide",
      hidden: true,
    });
    expect(expandedAnimDuration).toEqual({
      type: "unparsed",
      value: "1s,2s",
      hidden: true,
    });
    for (const styleDecl of hiddenMultiLayerAnimationState.styles.values()) {
      expect(styleDecl.value.hidden).toBe(true);
      if (styleDecl.value.type === "layers") {
        expect(
          styleDecl.value.value.every((item) => item.hidden === true)
        ).toBe(true);
        expect(toValue(styleDecl.value)).toBe("none");
      }
    }
    expect(toValue(expandedAnimName)).toBe("none");
    expect(toValue(expandedAnimDuration)).toBe("none");
    expect(
      splitAnimationStyleValueLayers("animation-name", expandedAnimName!).map(
        (item) => item.hidden
      )
    ).toEqual([true, true]);
    expect(
      splitAnimationStyleValueLayers(
        "animation-duration",
        expandedAnimDuration!
      ).map((item) => item.hidden)
    ).toEqual([true, true]);
    expect(hasActiveAnimationValue(expandedAnimName!)).toBe(false);
    expect(
      getInstanceReducedMotionStates({
        index: buildReducedMotionIndex({
          breakpoints: hiddenMultiLayerAnimationState.breakpoints.values(),
          styles: hiddenMultiLayerAnimationState.styles.values(),
          styleSources: hiddenMultiLayerAnimationState.styleSources.values(),
          styleSourceSelections:
            hiddenMultiLayerAnimationState.styleSourceSelections.values(),
        }),
        styleSourceIds: ["card-local"],
      })
    ).toEqual([]);

    // 2. Mixed hidden var() + normal animation layer retains unexpanded shorthand without conflicting longhands
    const mixedVarValue: StyleValue = {
      type: "layers",
      value: [
        { type: "var", value: "my-anim", hidden: true },
        { type: "unparsed", value: "fade 1s linear" },
      ],
    };
    const mixedVarState = applyStyle(makeState(), "animation", mixedVarValue);
    expect(Array.from(mixedVarState.styles.keys())).toEqual([
      "card-local:base:animation:",
    ]);
    expect(
      mixedVarState.styles.get("card-local:base:animation:")?.value
    ).toEqual(mixedVarValue);

    // 3. All-hidden layers in animation shorthand validate authored CSS and preserve all hidden flags
    const allHiddenAnimation: StyleValue = {
      type: "layers",
      value: [
        { type: "unparsed", value: "fade 1s", hidden: true },
        { type: "unparsed", value: "slide 2s", hidden: true },
      ],
    };
    const allHiddenState = applyStyle(
      makeState(),
      "animation",
      allHiddenAnimation
    );
    expect(Array.from(allHiddenState.styles.keys())).toEqual([
      "card-local:base:animation:",
    ]);
    expect(
      allHiddenState.styles.get("card-local:base:animation:")?.value
    ).toEqual(allHiddenAnimation);

    // 4. Outer-hidden layers (both without and with inner hidden) preserve outer hidden
    // and propagate hidden:true to every inner layer item so serialization and reduced-motion see no active animation
    const expectedAllHiddenOuterLayers: StyleValue = {
      type: "layers",
      hidden: true,
      value: [
        { type: "unparsed", value: "fade 1s", hidden: true },
        { type: "unparsed", value: "slide 2s", hidden: true },
      ],
    };
    const outerHiddenOnlyValue: StyleValue = {
      type: "layers",
      hidden: true,
      value: [
        { type: "unparsed", value: "fade 1s" },
        { type: "unparsed", value: "slide 2s" },
      ],
    };
    const outerHiddenOnly = applyStyle(
      makeState(),
      "animation",
      outerHiddenOnlyValue
    );
    expect(Array.from(outerHiddenOnly.styles.keys())).toEqual([
      "card-local:base:animation:",
    ]);
    const storedOuterHiddenOnly = outerHiddenOnly.styles.get(
      "card-local:base:animation:"
    )?.value;
    expect(storedOuterHiddenOnly).toEqual(expectedAllHiddenOuterLayers);
    expect(toValue(storedOuterHiddenOnly)).toBe("none");
    expect(hasActiveAnimationValue(storedOuterHiddenOnly!)).toBe(false);
    expect(
      getInstanceReducedMotionStates({
        index: buildReducedMotionIndex({
          breakpoints: outerHiddenOnly.breakpoints.values(),
          styles: outerHiddenOnly.styles.values(),
          styleSources: outerHiddenOnly.styleSources.values(),
          styleSourceSelections: outerHiddenOnly.styleSourceSelections.values(),
        }),
        styleSourceIds: ["card-local"],
      })
    ).toEqual([]);

    const outerAndInnerHiddenValue: StyleValue = {
      type: "layers",
      hidden: true,
      value: [
        { type: "unparsed", value: "fade 1s", hidden: true },
        { type: "unparsed", value: "slide 2s" },
      ],
    };
    const outerAndInnerHidden = applyStyle(
      makeState(),
      "animation",
      outerAndInnerHiddenValue
    );
    expect(Array.from(outerAndInnerHidden.styles.keys())).toEqual([
      "card-local:base:animation:",
    ]);
    const storedOuterAndInnerHidden = outerAndInnerHidden.styles.get(
      "card-local:base:animation:"
    )?.value;
    expect(storedOuterAndInnerHidden).toEqual(expectedAllHiddenOuterLayers);
    expect(toValue(storedOuterAndInnerHidden)).toBe("none");
    expect(hasActiveAnimationValue(storedOuterAndInnerHidden!)).toBe(false);
    expect(
      getInstanceReducedMotionStates({
        index: buildReducedMotionIndex({
          breakpoints: outerAndInnerHidden.breakpoints.values(),
          styles: outerAndInnerHidden.styles.values(),
          styleSources: outerAndInnerHidden.styleSources.values(),
          styleSourceSelections:
            outerAndInnerHidden.styleSourceSelections.values(),
        }),
        styleSourceIds: ["card-local"],
      })
    ).toEqual([]);

    // 5. Invalid shorthand CSS is rejected even when hidden (top-level, per-layer, all-hidden, or nested)
    for (const invalidValue of [
      { type: "unparsed", value: "10px 20px 30px 40px 50px", hidden: true },
      {
        type: "layers",
        value: [
          { type: "unparsed", value: "fade 1s" },
          { type: "unparsed", value: "!!!invalid!!!", hidden: true },
        ],
      },
      {
        type: "layers",
        value: [{ type: "unparsed", value: "!!!invalid!!!", hidden: true }],
      },
      {
        type: "tuple",
        value: [
          { type: "unparsed", value: "!!!invalid!!!", hidden: true },
          { type: "unit", value: 1, unit: "s" },
        ],
      },
    ] as StyleValue[]) {
      expect(() => applyStyle(makeState(), "animation", invalidValue)).toThrow(
        /Invalid value for shorthand CSS property "animation"/
      );
    }

    // 6. Single-valued expansion outputs (e.g. background-color or 1-layer layers) retain safe unexpanded shorthand
    const bgWithColor: StyleValue = {
      type: "layers",
      value: [
        { type: "unparsed", value: "linear-gradient(red, blue)", hidden: true },
        { type: "unparsed", value: "linear-gradient(green, yellow) white" },
      ],
    };
    const bgState = applyStyle(makeState(), "background", bgWithColor);
    expect(Array.from(bgState.styles.keys())).toEqual([
      "card-local:base:background:",
    ]);
    expect(bgState.styles.get("card-local:base:background:")?.value).toEqual(
      bgWithColor
    );

    const singleLayerHidden: StyleValue = {
      type: "layers",
      value: [{ type: "unparsed", value: "fade 1s", hidden: true }],
    };
    const singleLayerState = applyStyle(
      makeState(),
      "animation",
      singleLayerHidden
    );
    expect(Array.from(singleLayerState.styles.keys())).toEqual([
      "card-local:base:animation:",
    ]);
    expect(
      singleLayerState.styles.get("card-local:base:animation:")?.value
    ).toEqual(singleLayerHidden);

    // 7. Nested hidden inside tuple, function.args, color.alpha, and shadow retains hidden metadata cleanly
    const nestedTuple: StyleValue = {
      type: "tuple",
      value: [
        { type: "unparsed", value: "fade", hidden: true },
        { type: "unit", value: 1, unit: "s" },
      ],
    };
    const tupleState = applyStyle(makeState(), "animation", nestedTuple);
    expect(tupleState.styles.get("card-local:base:animation:")?.value).toEqual(
      nestedTuple
    );

    const nestedFunction: StyleValue = {
      type: "function",
      name: "linear-gradient",
      args: {
        type: "layers",
        value: [
          { type: "keyword", value: "red", hidden: true },
          { type: "keyword", value: "blue" },
        ],
      },
    };
    const fnState = applyStyle(makeState(), "background", nestedFunction);
    expect(Array.from(fnState.styles.keys())).toEqual([
      "card-local:base:background:",
    ]);
    expect(fnState.styles.get("card-local:base:background:")?.value).toEqual(
      nestedFunction
    );

    const nestedAlphaColor: StyleValue = {
      type: "tuple",
      value: [
        { type: "unit", value: 1, unit: "px" },
        { type: "keyword", value: "solid" },
        {
          type: "color",
          colorSpace: "srgb",
          components: [1, 0, 0],
          alpha: { type: "var", value: "alpha", hidden: true },
        },
      ],
    };
    const borderState = applyStyle(makeState(), "border", nestedAlphaColor);
    expect(Array.from(borderState.styles.keys())).toEqual([
      "card-local:base:border:",
    ]);
    expect(borderState.styles.get("card-local:base:border:")?.value).toEqual(
      nestedAlphaColor
    );

    const nestedShadow: StyleValue = {
      type: "shadow",
      position: "outset",
      offsetX: { type: "unit", value: 0, unit: "px" },
      offsetY: { type: "unit", value: 2, unit: "px" },
      blur: { type: "unit", value: 4, unit: "px", hidden: true },
    };
    const shadowState = applyStyle(makeState(), "boxShadow", nestedShadow);
    expect(shadowState.styles.get("card-local:base:boxShadow:")?.value).toEqual(
      nestedShadow
    );
  });

  test("listGlobalKeyframes withUsage resolves HTML tag style sources from tag props as well as component tags", () => {
    const breakpoints = new Map<string, Breakpoint>([
      ["base", { id: "base", label: "Base" }],
    ]);
    const state = {
      breakpoints,
      instances: new Map<string, Instance>([
        [
          "prop-tagged",
          {
            type: "instance",
            id: "prop-tagged",
            component: "Box",
            children: [],
          },
        ],
      ]),
      props: new Map<string, Prop>([
        [
          "tag-prop",
          {
            id: "tag-prop",
            instanceId: "prop-tagged",
            name: "tag",
            type: "string",
            value: "article",
          },
        ],
      ]),
      styleSources: new Map<string, StyleSource>([
        ["root-local", { type: "local", id: "root-local" }],
        [
          "tag-style:article",
          { type: "tag", id: "tag-style:article", tag: "article" },
        ],
      ]),
      styleSourceSelections: new Map<string, StyleSourceSelection>([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
      ]),
      styles: new Map<string, StyleDecl>([
        [
          "root-local:base:@keyframes reveal:",
          {
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes reveal",
            value: {
              type: "keyframes",
              value: [
                { offset: 0, styles: {} },
                { offset: 1, styles: {} },
              ],
            },
          },
        ],
        [
          "tag-style:article:base:animationName:",
          {
            styleSourceId: "tag-style:article",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "reveal" },
          },
        ],
      ]),
    };
    const result = listGlobalKeyframes(state, { withUsage: true });
    expect(result.keyframes[0]?.usage).toEqual({
      count: 1,
      styleSourceIds: ["tag-style:article"],
      instanceIds: ["prop-tagged"],
    });
  });

  test("renameGlobalKeyframes rejects malformed and stateful target collisions on active Global Root declarations", () => {
    const breakpoints = new Map<string, Breakpoint>([
      ["base", { id: "base", label: "Base" }],
    ]);
    const makeState = (extraStyles: StyleDecl[]) => ({
      breakpoints,
      styleSources: new Map<string, StyleSource>([
        ["root-local", { type: "local", id: "root-local" }],
        ["child-local", { type: "local", id: "child-local" }],
      ]),
      styleSourceSelections: new Map<string, StyleSourceSelection>([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
        ["child", { instanceId: "child", values: ["child-local"] }],
      ]),
      styles: new Map<string, StyleDecl>(
        [
          {
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes fade-in" as StyleProperty,
            value: {
              type: "keyframes" as const,
              value: [{ offset: 0, styles: {} }],
            },
          },
          ...extraStyles,
        ].map((decl) => [getStyleDeclKey(decl), decl])
      ),
    });

    // Malformed non-keyframes value on Global Root collides
    expect(() =>
      renameGlobalKeyframes(
        makeState([
          {
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes bad-target" as StyleProperty,
            value: { type: "unparsed", value: "not-keyframes" },
          },
        ]),
        { oldName: "fade-in", newName: "bad-target" }
      )
    ).toThrow("A global keyframe with this name already exists.");

    // Stateful @keyframes declaration on Global Root collides
    expect(() =>
      renameGlobalKeyframes(
        makeState([
          {
            styleSourceId: "root-local",
            breakpointId: "base",
            state: ":hover",
            property: "@keyframes hover-target" as StyleProperty,
            value: { type: "keyframes", value: [{ offset: 0, styles: {} }] },
          },
        ]),
        { oldName: "fade-in", newName: "hover-target" }
      )
    ).toThrow("A global keyframe with this name already exists.");

    // Orphan-breakpoint or non-root declarations do not collide
    expect(
      renameGlobalKeyframes(
        makeState([
          {
            styleSourceId: "root-local",
            breakpointId: "orphan-bp",
            property: "@keyframes ok-target" as StyleProperty,
            value: { type: "unparsed", value: "ignored" },
          },
          {
            styleSourceId: "child-local",
            breakpointId: "base",
            property: "@keyframes ok-target" as StyleProperty,
            value: { type: "keyframes", value: [{ offset: 0, styles: {} }] },
          },
        ]),
        { oldName: "fade-in", newName: "ok-target" }
      ).result
    ).toMatchObject({ oldName: "fade-in", newName: "ok-target" });
  });

  test("renameGlobalKeyframes checks old-name presence before same-name no-op and preserves invalidation", () => {
    const breakpoints = new Map<string, Breakpoint>([
      ["base", { id: "base", label: "Base" }],
    ]);
    const state = {
      breakpoints,
      styleSources: new Map<string, StyleSource>([
        ["root-local", { type: "local", id: "root-local" }],
        ["child-local", { type: "local", id: "child-local" }],
      ]),
      styleSourceSelections: new Map<string, StyleSourceSelection>([
        [
          ROOT_INSTANCE_ID,
          { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
        ],
      ]),
      styles: new Map<string, StyleDecl>([
        [
          "root-local:base:@keyframes fade-in:",
          {
            styleSourceId: "root-local",
            breakpointId: "base",
            property: "@keyframes fade-in",
            value: {
              type: "keyframes",
              hidden: true,
              value: [{ offset: 0, styles: {} }],
            },
          },
        ],
        [
          "child-local:base:animationName:",
          {
            styleSourceId: "child-local",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "fade-in" },
          },
        ],
      ]),
    };

    expect(() =>
      renameGlobalKeyframes(state, { oldName: "missing", newName: "missing" })
    ).toThrow("No Global Root @keyframes named “missing” were found.");

    const sameNameMutation = renameGlobalKeyframes(state, {
      oldName: "fade-in",
      newName: "fade-in",
    });
    expect(sameNameMutation).toEqual({
      kind: "mutation",
      noop: true,
      payload: [],
      result: {
        oldName: "fade-in",
        newName: "fade-in",
        styleKeys: [],
        referenceCount: 0,
      },
      invalidatesNamespaces: ["styles"],
    });
  });

  test("Global Root keyframe operations handle duplicate names, multiple local sources, and duplicate source ID precedence", () => {
    const breakpoints = new Map<string, Breakpoint>([
      ["base", { id: "base", label: "Base" }],
    ]);
    const kf = (fromOpacity: number): StyleValue => ({
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: {
            opacity: { type: "unit", unit: "number", value: fromOpacity },
          },
        },
      ],
    });
    const state = {
      breakpoints,
      instances: new Map<string, Instance>(),
      props: new Map<string, Prop>(),
      styleSources: new Map<string, StyleSource>([
        ["root-a", { type: "local", id: "root-a" }],
        ["root-b", { type: "local", id: "root-b" }],
        ["child-local", { type: "local", id: "child-local" }],
      ]),
      styleSourceSelections: new Map<string, StyleSourceSelection>([
        [
          ROOT_INSTANCE_ID,
          // Duplicate root-a later in selection must outrank root-b
          {
            instanceId: ROOT_INSTANCE_ID,
            values: ["root-a", "root-b", "root-a"],
          },
        ],
      ]),
      styles: new Map<string, StyleDecl>([
        [
          "root-a:base:@keyframes fade-in:",
          {
            styleSourceId: "root-a",
            breakpointId: "base",
            property: "@keyframes fade-in",
            value: kf(0.1),
          },
        ],
        [
          "root-b:base:@keyframes fade-in:",
          {
            styleSourceId: "root-b",
            breakpointId: "base",
            property: "@keyframes fade-in",
            value: kf(0.9),
          },
        ],
        [
          "child-local:base:animationName:",
          {
            styleSourceId: "child-local",
            breakpointId: "base",
            property: "animationName",
            value: { type: "unparsed", value: "fade-in" },
          },
        ],
      ]),
    };

    // Unscoped listing preserves both sources ordered by last-occurrence rank (root-b rank 1, root-a rank 2)
    const listedAll = listGlobalKeyframes(state);
    expect(listedAll.keyframes.map((item) => item.styleSourceId)).toEqual([
      "root-b",
      "root-a",
    ]);

    // Cascaded listing picks root-a (last-occurrence rank 2) over root-b (rank 1)
    const cascaded = listGlobalKeyframes(state, {
      breakpoint: "base",
      verbose: true,
    });
    expect(cascaded.keyframes).toHaveLength(1);
    expect(cascaded.keyframes[0]).toMatchObject({
      name: "fade-in",
      styleSourceId: "root-a",
      value: kf(0.1),
    });

    // Renaming updates definitions across all root local sources
    const renamed = renameGlobalKeyframes(state, {
      oldName: "fade-in",
      newName: "fade-up",
    });
    expect(renamed.result.styleKeys).toEqual(
      expect.arrayContaining([
        "root-a:base:@keyframes fade-in:",
        "root-a:base:@keyframes fade-up:",
        "root-b:base:@keyframes fade-in:",
        "root-b:base:@keyframes fade-up:",
        "child-local:base:animationName:",
      ])
    );

    // Duplicate names in delete deduplicate result.names and reference counts while removing all root local sources
    expect(() =>
      deleteGlobalKeyframes(state, { names: ["fade-in", "fade-in"] })
    ).toThrow(
      "Global keyframes are still referenced by 1 animation styles. Set force to true to delete them."
    );
    const deleted = deleteGlobalKeyframes(state, {
      names: ["fade-in", "fade-in"],
      force: true,
    });
    expect(deleted.result).toEqual({
      names: ["fade-in"],
      styleKeys: [
        "root-a:base:@keyframes fade-in:",
        "root-b:base:@keyframes fade-in:",
      ],
      references: [{ name: "fade-in", count: 1 }],
    });
  });

  test("Global Root keyframe operations enforce exact validation order", () => {
    const emptyStylesState = {
      styles: new Map<string, StyleDecl>(),
      styleSources: new Map<string, StyleSource>(),
      styleSourceSelections: new Map<string, StyleSourceSelection>(),
    };
    const breakpoints = new Map<string, Breakpoint>([
      ["base", { id: "base", label: "Base" }],
    ]);

    // renameGlobalKeyframes validates newName BEFORE missing namespaces or oldName
    for (const state of [{}, emptyStylesState]) {
      expect(() =>
        renameGlobalKeyframes(state, {
          oldName: "missing",
          newName: "invalid name",
        })
      ).toThrow(/Use a CSS identifier/);
    }
    expect(() =>
      renameGlobalKeyframes(
        { breakpoints },
        { oldName: "fade-in", newName: "fade-up" }
      )
    ).toThrow("Style namespaces are missing");
    expect(() =>
      renameGlobalKeyframes(emptyStylesState, {
        oldName: "fade-in",
        newName: "fade-up",
      })
    ).toThrow("Breakpoints namespace is missing");

    // listGlobalKeyframes and deleteGlobalKeyframes validate style namespaces -> breakpoints -> breakpoint id
    for (const run of [
      (state: Parameters<typeof listGlobalKeyframes>[0]) =>
        listGlobalKeyframes(state, { breakpoint: "unknown" }),
      (state: Parameters<typeof deleteGlobalKeyframes>[0]) =>
        deleteGlobalKeyframes(state, {
          names: ["fade"],
          breakpoint: "unknown",
        }),
    ]) {
      expect(() => run({})).toThrow("Style namespaces are missing");
      expect(() => run(emptyStylesState)).toThrow(
        "Breakpoints namespace is missing"
      );
      expect(() => run({ ...emptyStylesState, breakpoints })).toThrow(
        "Breakpoint not found"
      );
    }
  });

  test("listGlobalKeyframes, renameGlobalKeyframes, and deleteGlobalKeyframes track and update Animation Group keyframeName references", () => {
    const breakpoints = new Map([["base", { id: "base", label: "Base" }]]);
    const styleSources = new Map([
      ["root-local", { id: "root-local", type: "local" as const }],
    ]);
    const styleSourceSelections = new Map([
      [
        ROOT_INSTANCE_ID,
        { instanceId: ROOT_INSTANCE_ID, values: ["root-local"] },
      ],
    ]);
    const fadeDecl = {
      styleSourceId: "root-local",
      breakpointId: "base",
      property: "@keyframes fade-in" as const,
      value: {
        type: "keyframes" as const,
        value: [
          {
            offset: 0,
            styles: {
              opacity: {
                type: "unit" as const,
                unit: "number" as const,
                value: 0,
              },
            },
          },
          {
            offset: 1,
            styles: {
              opacity: {
                type: "unit" as const,
                unit: "number" as const,
                value: 1,
              },
            },
          },
        ],
      },
    };
    const styles = new Map([[getStyleDeclKey(fadeDecl), fadeDecl]]);
    const props = new Map([
      [
        "anim-prop-1",
        {
          id: "anim-prop-1",
          instanceId: "anim-group-1",
          name: "action",
          type: "animationAction" as const,
          value: {
            type: "view" as const,
            animations: [
              {
                keyframeName: "fade-in",
                timing: { fill: "both" as const },
                keyframes: [],
              },
            ],
          },
        },
      ],
    ]);
    const state = {
      breakpoints,
      styleSources,
      styleSourceSelections,
      styles,
      props,
      instances: new Map(),
    };

    const listed = listGlobalKeyframes(state, { withUsage: true });
    expect(listed.keyframes).toEqual([
      expect.objectContaining({
        name: "fade-in",
        usage: {
          count: 1,
          styleSourceIds: [],
          instanceIds: ["anim-group-1"],
        },
      }),
    ]);

    expect(() => deleteGlobalKeyframes(state, { names: ["fade-in"] })).toThrow(
      /still referenced/
    );

    const renamed = renameGlobalKeyframes(state, {
      oldName: "fade-in",
      newName: "fade-up",
    });
    expect(renamed.result).toEqual(
      expect.objectContaining({
        oldName: "fade-in",
        newName: "fade-up",
        propIds: ["anim-prop-1"],
        referenceCount: 1,
      })
    );
    expect(renamed.invalidatesNamespaces).toEqual(["styles", "props"]);
    expect(renamed.payload).toEqual(
      expect.arrayContaining([
        {
          namespace: "props",
          patches: [
            {
              op: "replace",
              path: ["anim-prop-1"],
              value: expect.objectContaining({
                id: "anim-prop-1",
                value: expect.objectContaining({
                  animations: [
                    expect.objectContaining({ keyframeName: "fade-up" }),
                  ],
                }),
              }),
            },
          ],
        },
      ])
    );
  });
});

test("reordering sources preserves every existing occurrence", () => {
  const state = {
    instances: new Map([
      [
        "box",
        {
          id: "box",
          type: "instance" as const,
          component: "Box",
          children: [],
        },
      ],
    ]),
    styleSources: sources([token("a", "A"), token("b", "B"), token("c", "C")]),
    styleSourceSelections: new Map([
      ["box", { instanceId: "box", values: ["a", "b", "c"] }],
    ]),
  };
  expect(() =>
    reorderStyleSources(state, {
      instanceId: "box",
      styleSourceIds: ["a", "b", "a"],
    })
  ).toThrow();
  state.styleSourceSelections.get("box")!.values = ["a", "b", "a"];
  expect(() =>
    reorderStyleSources(state, {
      instanceId: "box",
      styleSourceIds: ["a", "a", "b"],
    })
  ).not.toThrow();
  expect(() =>
    reorderStyleSources(state, {
      instanceId: "box",
      styleSourceIds: ["a", "b", "b"],
    })
  ).toThrow();
});

test("attaching a token once per instance in a batch", () => {
  const payload = createStyleSourceSelectionAttachPayload({
    instanceIds: ["box", "box"],
    styleSourceSelections: [{ instanceId: "box", values: ["local"] }],
    styleSources: sources([token("token", "Token"), local("local")]),
    styleSourceId: "token",
  });
  expect(payload[0]?.patches).toHaveLength(1);
});

test("local style creation cannot add an already attached source ID", () => {
  expect(() =>
    createLocalStyleSourcePlan({
      styleSources: sources([token("token", "Token")]),
      styleSourceSelection: { instanceId: "instance", values: ["token"] },
      instanceId: "instance",
      createId: () => "token",
    })
  ).toThrow();
});

test("repeated instances in token extraction attach the token once", () => {
  const selections: StyleSourceSelections = new Map([
    ["box", { instanceId: "box", values: ["old-token", "local"] }],
  ]);
  const styleSources = sources([token("old-token", "Old"), local("local")]);
  const extraction = createDesignTokenExtractionPayload({
    tokenId: "new-token",
    tokenName: "New",
    instanceIds: ["box", "box"],
    styleSources,
    styleSourceSelections: selections.values(),
    styles: [],
  });
  const afterExtraction = applyBuilderPatchTransactions(
    { styleSources, styleSourceSelections: selections },
    [{ id: "extract", payload: extraction.payload }]
  ).state;
  expect(afterExtraction.styleSourceSelections?.get("box")?.values).toEqual([
    "old-token",
    "new-token",
    "local",
  ]);
});

test("repeated instances in token detachment do not remove another source", () => {
  const selections: StyleSourceSelections = new Map([
    ["box", { instanceId: "box", values: ["token", "local"] }],
  ]);
  const payload = createStyleSourceSelectionDetachPayload({
    instanceIds: ["box", "box"],
    styleSourceSelections: selections.values(),
    styleSourceId: "token",
  });
  const result = applyBuilderPatchTransactions(
    { styleSourceSelections: selections },
    [{ id: "detach", payload }]
  ).state;
  expect(result.styleSourceSelections?.get("box")?.values).toEqual(["local"]);
});
