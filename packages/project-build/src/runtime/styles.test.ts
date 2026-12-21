import { enableMapSet } from "immer";
import { describe, expect, test } from "vitest";
import {
  type Breakpoint,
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
import {
  createRegularStyleSheet,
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

  test("creates design token style inputs from styles map and declarations", () => {
    expect(
      createDesignTokenStyleInputs({
        styles: {
          color: { type: "keyword", value: "red" },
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
      {
        property: "fontSize",
        value: { type: "unit", value: 16, unit: "px" },
        breakpoint: "desktop",
      },
    ]);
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
});
