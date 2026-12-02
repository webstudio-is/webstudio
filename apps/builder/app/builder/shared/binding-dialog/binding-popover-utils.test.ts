import { describe, expect, test } from "vitest";
import { encodeDataVariableName } from "@webstudio-is/project-build/runtime";
import { MAX_TREE_DEPTH } from "./binding-data-tree";
import {
  buildScopeEntries,
  buildSearchableScopeEntries,
  deriveSelectedTreeState,
  filterSearchableScopeEntries,
  getBindingValidationResult,
  getPreviewTargetKey,
  resolveActivePreviewTarget,
  resolveExpressionTarget,
  resolveInitialPreviewTarget,
  traverseScopeTerms,
} from "./binding-popover-utils";

describe("buildScopeEntries", () => {
  test("shadows earlier entries that share the same display alias", () => {
    const scope = {
      globalSystem: { origin: "global" },
      userName: "Alice",
      pageSystem: { origin: "page" },
    };
    const aliases = new Map([
      ["globalSystem", "system"],
      ["userName", "user"],
      ["pageSystem", "system"],
    ]);

    expect(buildScopeEntries(scope, aliases)).toEqual([
      ["pageSystem", { origin: "page" }],
      ["userName", "Alice"],
    ]);
  });

  test("falls back to raw identifier when alias is absent", () => {
    const scope = {
      rawVar: 123,
      aliasedVar: 456,
    };
    const aliases = new Map([["aliasedVar", "displayVar"]]);

    expect(buildScopeEntries(scope, aliases)).toEqual([
      ["rawVar", 123],
      ["aliasedVar", 456],
    ]);
  });
});

describe("resolveExpressionTarget and resolveInitialPreviewTarget", () => {
  const scopeEntries: Array<[string, unknown]> = [
    [
      "pageSystemId",
      {
        params: { slug: "hello-world" },
        items: [{ title: "First" }, { title: "Second" }],
      },
    ],
    ["collectionId", { "first-name": "Ada" }],
  ];
  const aliases = new Map([
    ["globalSystemId", "system"],
    ["pageSystemId", "system"],
    ["collectionId", "Collection Item"],
  ]);

  test("resolves nested object, array, and bracketed paths using aliases", () => {
    expect(
      resolveExpressionTarget({
        expression: "system.items[1].title",
        scopeEntries,
        aliases,
      })
    ).toEqual({
      variableId: "pageSystemId",
      segments: ["items", 1, "title"],
    });

    expect(
      resolveExpressionTarget({
        expression: `${encodeDataVariableName("Collection Item")}["first-name"]`,
        scopeEntries,
        aliases,
      })
    ).toEqual({
      variableId: "collectionId",
      segments: ["first-name"],
    });

    const sparse = [];
    sparse[2] = { label: "third" };
    const arrayEntries: Array<[string, unknown]> = [
      ["arrId", { sparse, keyedObj: { "0": { ok: true } } }],
    ];
    const arrayAliases = new Map([["arrId", "arr"]]);
    expect(
      resolveExpressionTarget({
        expression: "arr.sparse[2].label",
        scopeEntries: arrayEntries,
        aliases: arrayAliases,
      })
    ).toEqual({
      variableId: "arrId",
      segments: ["sparse", 2, "label"],
    });
    expect(
      resolveExpressionTarget({
        expression: 'arr.keyedObj["0"].ok',
        scopeEntries: arrayEntries,
        aliases: arrayAliases,
      })
    ).toEqual({
      variableId: "arrId",
      segments: ["keyedObj", "0", "ok"],
    });
    expect(
      resolveExpressionTarget({
        expression: "arr.sparse[-1]",
        scopeEntries: arrayEntries,
        aliases: arrayAliases,
      })
    ).toBeUndefined();
    expect(
      resolveExpressionTarget({
        expression: 'arr.sparse["02"]',
        scopeEntries: arrayEntries,
        aliases: arrayAliases,
      })
    ).toBeUndefined();
  });

  test("returns undefined when expression does not resolve to a scope path", () => {
    expect(
      resolveExpressionTarget({
        expression: "system.missing.path",
        scopeEntries,
        aliases,
      })
    ).toBeUndefined();

    expect(
      resolveExpressionTarget({
        expression: "system.params.slug + '!'",
        scopeEntries,
        aliases,
      })
    ).toBeUndefined();
  });

  test("resolves initial preview target through expression, direct id, alias fallback, and first entry", () => {
    expect(
      resolveInitialPreviewTarget({
        expression: "system.params.slug",
        scopeEntries,
        aliases,
      })
    ).toEqual({
      variableId: "pageSystemId",
      segments: ["params", "slug"],
    });

    expect(
      resolveInitialPreviewTarget({
        expression: "collectionId + '!'",
        scopeEntries,
        aliases,
      })
    ).toEqual({
      variableId: "collectionId",
      segments: [],
    });

    // Falls back via shared alias when the expression references a shadowed id
    expect(
      resolveInitialPreviewTarget({
        expression: "globalSystemId + '!'",
        scopeEntries: [
          ["collectionId", { "first-name": "Ada" }],
          ["pageSystemId", { params: { slug: "hello-world" } }],
        ],
        aliases,
      })
    ).toEqual({
      variableId: "pageSystemId",
      segments: [],
    });

    expect(
      resolveInitialPreviewTarget({
        expression: "unknownVar",
        scopeEntries,
        aliases,
      })
    ).toEqual({
      variableId: "pageSystemId",
      segments: [],
    });

    expect(
      resolveInitialPreviewTarget({
        expression: "unknownVar",
        scopeEntries: [],
        aliases,
      })
    ).toBeUndefined();
  });
});

describe("getPreviewTargetKey", () => {
  test("returns undefined for undefined target and stable JSON key for target paths", () => {
    expect(getPreviewTargetKey(undefined)).toBeUndefined();
    expect(getPreviewTargetKey({ variableId: "var1", segments: [] })).toBe(
      '["var1"]'
    );
    expect(
      getPreviewTargetKey({
        variableId: "var1",
        segments: ["items", 1, "title"],
      })
    ).toBe('["var1","items",1,"title"]');
    expect(
      getPreviewTargetKey({
        variableId: "var1",
        segments: ["items", 1, "title"],
      })
    ).toBe(
      getPreviewTargetKey({
        variableId: "var1",
        segments: ["items", 1, "title"],
      })
    );
  });
});

describe("resolveActivePreviewTarget", () => {
  const scopeEntries: Array<[string, unknown]> = [
    ["first", { a: 1 }],
    ["second", { b: 2 }],
  ];

  test("keeps valid previewTarget and falls back to first entry otherwise", () => {
    expect(
      resolveActivePreviewTarget({
        previewTarget: { variableId: "second", segments: ["b"] },
        scopeEntries,
      })
    ).toEqual({ variableId: "second", segments: ["b"] });

    expect(
      resolveActivePreviewTarget({
        previewTarget: { variableId: "removed", segments: ["x"] },
        scopeEntries,
      })
    ).toEqual({ variableId: "first", segments: [] });

    expect(
      resolveActivePreviewTarget({
        previewTarget: undefined,
        scopeEntries: [],
      })
    ).toBeUndefined();
  });
});

describe("deriveSelectedTreeState", () => {
  test("derives variable-prefixed ancestorIds and visibleRanges for paged arrays", () => {
    const items = Array.from({ length: 120 }, (_, index) => ({
      name: `Item ${index}`,
    }));

    const state = deriveSelectedTreeState({
      variableId: "dataId",
      segments: ["items", 105, "name"],
      value: { items },
    });

    expect(state).toBeDefined();
    expect(state?.ancestorIds).toEqual([
      '["dataId"]',
      '["dataId","items"]',
      '["dataId","items",105]',
    ]);
    expect(state?.visibleRanges.get('["dataId","items"]')).toEqual({
      start: 100,
      end: 200,
    });
  });

  test("returns undefined when variable or path cannot be resolved", () => {
    expect(
      deriveSelectedTreeState({
        variableId: undefined,
        segments: [],
        value: {},
      })
    ).toBeUndefined();

    expect(
      deriveSelectedTreeState({
        variableId: "dataId",
        segments: ["missing"],
        value: { present: 1 },
      })
    ).toBeUndefined();
  });

  test("handles sparse arrays, numeric keys on objects, throwing getters, and max depth", () => {
    const sparse = [];
    sparse[1] = { title: "ok" };
    expect(
      deriveSelectedTreeState({
        variableId: "dataId",
        segments: ["sparse", 1, "title"],
        value: { sparse },
      })?.ancestorIds
    ).toEqual(['["dataId"]', '["dataId","sparse"]', '["dataId","sparse",1]']);

    expect(
      deriveSelectedTreeState({
        variableId: "dataId",
        segments: ["obj", 0, "ok"],
        value: { obj: { "0": { ok: true } } },
      })?.ancestorIds
    ).toEqual(['["dataId"]', '["dataId","obj"]', '["dataId","obj","0"]']);

    const throwing = {};
    Object.defineProperty(throwing, "bad", {
      enumerable: true,
      get: () => {
        throw new Error("boom");
      },
    });
    expect(
      deriveSelectedTreeState({
        variableId: "dataId",
        segments: ["bad"],
        value: throwing,
      })
    ).toBeUndefined();

    let deep: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 55; i += 1) {
      deep = { next: deep };
    }
    expect(
      deriveSelectedTreeState({
        variableId: "dataId",
        segments: Array.from({ length: 51 }, () => "next"),
        value: deep,
      })
    ).toBeUndefined();
  });
});

describe("getBindingValidationResult", () => {
  const aliases = new Map([["var1", "count"]]);

  test("returns zero errors for valid expressions using available variables", () => {
    expect(
      getBindingValidationResult({
        expression: "var1 + 1",
        aliases,
      })
    ).toEqual({
      errorsCount: 0,
      isInvalid: false,
    });
  });

  test("returns error count and invalid flag for syntax errors while ignoring warnings", () => {
    const unknownVarResult = getBindingValidationResult({
      expression: "missingVar + 1",
      aliases,
    });
    expect(unknownVarResult).toEqual({
      errorsCount: 0,
      isInvalid: false,
    });

    const syntaxErrorResult = getBindingValidationResult({
      expression: "var1 +",
      aliases,
    });
    expect(syntaxErrorResult.isInvalid).toBe(true);
    expect(syntaxErrorResult.errorsCount).toBeGreaterThan(0);
  });
});

describe("buildSearchableScopeEntries and filterSearchableScopeEntries", () => {
  const scopeEntries: Array<[string, unknown]> = [
    ["id1", { user: { email: "ada@example.com" } }],
    ["id2", { tags: ["design", "web"] }],
  ];
  const aliases = new Map([
    ["id1", "Profile"],
    ["id2", "Settings"],
  ]);

  test("builds searchable entries and fuzzy matches by alias name and indexed terms", () => {
    const searchable = buildSearchableScopeEntries({
      scopeEntries,
      aliases,
      termsByIndex: [
        Array.from(new Set(traverseScopeTerms(scopeEntries[0][1]))),
        Array.from(new Set(traverseScopeTerms(scopeEntries[1][1]))),
      ],
    });

    expect(
      filterSearchableScopeEntries({
        scopeEntries,
        searchableScopeEntries: searchable,
        search: "   ",
      })
    ).toBe(scopeEntries);

    expect(
      filterSearchableScopeEntries({
        scopeEntries,
        searchableScopeEntries: searchable,
        search: "prof",
      })
    ).toEqual([scopeEntries[0]]);

    expect(
      filterSearchableScopeEntries({
        scopeEntries,
        searchableScopeEntries: searchable,
        search: "ada@example",
      })
    ).toEqual([scopeEntries[0]]);

    expect(
      filterSearchableScopeEntries({
        scopeEntries,
        searchableScopeEntries: searchable,
        search: "[1]",
      })
    ).toEqual([scopeEntries[1]]);
  });
});

describe("traverseScopeTerms", () => {
  test("yields primitive values, skips empty strings, and labels array indices", () => {
    expect(Array.from(traverseScopeTerms(undefined))).toEqual(["undefined"]);
    expect(Array.from(traverseScopeTerms(null))).toEqual(["null"]);
    expect(Array.from(traverseScopeTerms(""))).toEqual([]);
    expect(Array.from(traverseScopeTerms(42n))).toEqual(["42"]);

    const arrayWithExtraProp = Object.assign(["alpha", 0, false], {
      customKey: "extra",
    });
    expect(Array.from(traverseScopeTerms(arrayWithExtraProp))).toEqual([
      "[0]",
      "alpha",
      "[1]",
      "0",
      "[2]",
      "false",
      "customKey",
      "extra",
    ]);
  });

  test("handles cyclic object references without infinite recursion", () => {
    const node: Record<string, unknown> = { label: "root" };
    node.self = node;
    node.child = { parent: node, leaf: "value" };

    expect(Array.from(traverseScopeTerms(node))).toEqual([
      "label",
      "root",
      "self",
      "child",
      "parent",
      "leaf",
      "value",
    ]);
  });

  test("ignores throwing getters while preserving key and sibling traversal", () => {
    const value: Record<string, unknown> = {
      before: "ok",
    };
    Object.defineProperty(value, "broken", {
      enumerable: true,
      get() {
        throw new Error("boom");
      },
    });
    value.after = "still-here";

    expect(Array.from(traverseScopeTerms(value))).toEqual([
      "before",
      "ok",
      "broken",
      "after",
      "still-here",
    ]);
  });

  test("stops traversing objects at MAX_TREE_DEPTH", () => {
    const deepest = { tooDeep: "hidden" };
    let current: Record<string, unknown> = deepest;
    for (let depth = MAX_TREE_DEPTH - 1; depth >= 0; depth -= 1) {
      current = { [`level${depth}`]: current };
    }

    const terms = Array.from(traverseScopeTerms(current));
    expect(terms).toContain("level0");
    expect(terms).toContain(`level${MAX_TREE_DEPTH - 1}`);
    expect(terms).not.toContain("tooDeep");
    expect(terms).not.toContain("hidden");
  });
});
