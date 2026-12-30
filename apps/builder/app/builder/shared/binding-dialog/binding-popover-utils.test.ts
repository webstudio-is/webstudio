import { describe, expect, test } from "vitest";
import { encodeDataVariableName } from "@webstudio-is/project-build/runtime";
import { encodeDataSourceVariable, systemParameter } from "@webstudio-is/sdk";
import { MAX_TREE_DEPTH } from "./binding-data-tree";
import {
  buildScopeEntries,
  resolveBindingVariable,
  buildSearchableScopeEntries,
  deriveSelectedTreeState,
  evaluateBindingExpressionSync,
  filterSearchableScopeEntries,
  formatEvaluationError,
  getBindingValidationResult,
  getPreviewTargetKey,
  resolveActivePreviewTarget,
  resolveExpressionTarget,
  resolveInitialPreviewTarget,
  traverseScopeTerms,
} from "./binding-popover-utils";

test("resolves the synthetic global system without a stored variable", () => {
  expect(
    resolveBindingVariable(
      encodeDataSourceVariable(systemParameter.id),
      new Map(),
      new Map()
    )
  ).toBe(systemParameter);
});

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

describe("evaluateBindingExpressionSync", () => {
  test("returns empty for blank expressions and evaluates plain and encoded variable references", () => {
    const encodedId = encodeDataSourceVariable("item-1");
    const scope = {
      plain: { count: 3 },
      [encodedId]: { name: "Sneakers" },
    };
    const aliases = new Map([
      ["plain", "plain"],
      [encodedId, "item"],
    ]);

    expect(
      evaluateBindingExpressionSync({ expression: "   ", scope, aliases })
    ).toEqual({ status: "empty" });

    expect(
      evaluateBindingExpressionSync({
        expression: "plain.count + 2",
        scope,
        aliases,
      })
    ).toEqual({ status: "value", value: 5 });

    expect(
      evaluateBindingExpressionSync({
        expression: `${encodedId}.name`,
        scope,
        aliases,
      })
    ).toEqual({ status: "value", value: "Sneakers" });
  });

  test("returns syntax, lint, and runtime evaluation errors", () => {
    const scope = {
      broken: {
        get boom() {
          throw new Error("Getter failed");
        },
      },
      empty: null,
    };
    const aliases = new Map([
      ["broken", "broken"],
      ["empty", "empty"],
    ]);

    const syntaxError = evaluateBindingExpressionSync({
      expression: "1 +",
      scope,
      aliases,
    });
    expect(syntaxError.status).toBe("error");
    if (syntaxError.status === "error") {
      expect(syntaxError.message.length).toBeGreaterThan(0);
    }

    expect(
      evaluateBindingExpressionSync({
        expression: "broken.boom",
        scope,
        aliases,
      })
    ).toEqual({ status: "error", message: "Getter failed" });

    const runtimeMethodError = evaluateBindingExpressionSync({
      expression: '"".slice(0).repeat(-1)',
      scope,
      aliases,
    });
    expect(runtimeMethodError.status).toBe("error");
    if (runtimeMethodError.status === "error") {
      expect(runtimeMethodError.message.length).toBeGreaterThan(0);
    }
  });

  test("returns pending state and resolves direct and nested async expressions while keeping the sync fast path", async () => {
    const unhandledRejections: unknown[] = [];
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      unhandledRejections.push(event.reason);
    };
    window.addEventListener("unhandledrejection", onUnhandledRejection);

    try {
      const pending = Promise.resolve("done");
      const userId = encodeDataSourceVariable("async-user");
      const userPromise: PromiseLike<{ name: string }> = {
        then(onFulfilled) {
          return Promise.resolve({ name: "Ada" }).then(onFulfilled);
        },
      };
      const greetingPromise = Promise.resolve("Hello");
      let rejectFailing!: (reason?: unknown) => void;
      const failingPromise = new Promise((_resolve, reject) => {
        rejectFailing = reject;
      });
      let rejectStale!: (reason?: unknown) => void;
      const stalePromise = new Promise((_resolve, reject) => {
        rejectStale = reject;
      });
      const unreferencedPending = new Promise(() => {});

      const scope = {
        asyncValue: pending,
        [userId]: userPromise,
        greeting: greetingPromise,
        failing: failingPromise,
        stale: stalePromise,
        syncValue: { label: "instant" },
        unusedPending: unreferencedPending,
      };
      const aliases = new Map([
        ["asyncValue", "asyncValue"],
        [userId, "user"],
        ["greeting", "greeting"],
        ["failing", "failing"],
        ["stale", "stale"],
        ["syncValue", "syncValue"],
        ["unusedPending", "unusedPending"],
      ]);

      // Synchronous fast path when referenced identifiers are non-thenable,
      // even if unrelated scope entries are pending promises.
      expect(
        evaluateBindingExpressionSync({
          expression: "syncValue.label",
          scope,
          aliases,
        })
      ).toEqual({ status: "value", value: "instant" });

      // Direct promise-like identifier.
      const directResult = evaluateBindingExpressionSync({
        expression: "asyncValue",
        scope,
        aliases,
      });
      expect(directResult.status).toBe("pending");
      if (directResult.status === "pending") {
        await expect(directResult.promise).resolves.toBe("done");
      }

      // Nested member access on a PromiseLike identifier (encoded ID).
      const memberResult = evaluateBindingExpressionSync({
        expression: `${userId}.name`,
        scope,
        aliases,
      });
      expect(memberResult.status).toBe("pending");
      if (memberResult.status === "pending") {
        await expect(memberResult.promise).resolves.toBe("Ada");
      }

      // Operator on a PromiseLike identifier.
      const operatorResult = evaluateBindingExpressionSync({
        expression: 'greeting + "!"',
        scope,
        aliases,
      });
      expect(operatorResult.status).toBe("pending");
      if (operatorResult.status === "pending") {
        await expect(operatorResult.promise).resolves.toBe("Hello!");
      }

      // Rejection on nested async member access propagates cleanly.
      const rejectedResult = evaluateBindingExpressionSync({
        expression: "failing.name",
        scope,
        aliases,
      });
      expect(rejectedResult.status).toBe("pending");
      rejectFailing(new Error("Async fetch failed"));
      if (rejectedResult.status === "pending") {
        await expect(rejectedResult.promise).rejects.toThrow(
          "Async fetch failed"
        );
      }

      // Stale/discarded pending evaluation rejecting without a caller-attached handler must not cause unhandledrejection.
      const staleResult = evaluateBindingExpressionSync({
        expression: "stale.name",
        scope,
        aliases,
      });
      expect(staleResult.status).toBe("pending");
      rejectStale(new Error("Stale async failure"));

      // Post-resolution runtime error propagates into the rejection path.
      const brokenAsyncResult = evaluateBindingExpressionSync({
        expression: "brokenUser.boom",
        scope: {
          brokenUser: Promise.resolve({
            get boom() {
              throw new Error("Post-resolve getter boom");
            },
          }),
        },
        aliases: new Map([["brokenUser", "brokenUser"]]),
      });
      expect(brokenAsyncResult.status).toBe("pending");
      if (brokenAsyncResult.status === "pending") {
        await expect(brokenAsyncResult.promise).rejects.toThrow(
          "Post-resolve getter boom"
        );
      }

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandledRejections).toEqual([]);
    } finally {
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    }
  });

  test("detects type-based method errors on numeric variables, keeps errors alias-readable, and evaluates shadowed encoded IDs accurately", () => {
    const countId = encodeDataSourceVariable("count-id");
    const spacedId = encodeDataSourceVariable("spaced-id");
    const globalItemId = encodeDataSourceVariable("global-item");
    const pageItemId = encodeDataSourceVariable("page-item");
    const scope = {
      [countId]: 42,
      [spacedId]: { value: 1 },
      [globalItemId]: { source: "global" },
      [pageItemId]: { source: "page" },
    };
    const aliases = new Map([
      [countId, "count"],
      [spacedId, "My Var"],
      [globalItemId, "item"],
      [pageItemId, "item"],
    ]);

    // Method error on a numeric variable is caught by Result lint just like ExpressionEditor.
    const numericMethodError = evaluateBindingExpressionSync({
      expression: `${countId}.toUpperCase()`,
      scope,
      aliases,
    });
    expect(numericMethodError).toEqual({
      status: "error",
      message: '"toUpperCase" function is not supported',
    });

    // Alias-readable error without internal encoded IDs or $32$-encoded names.
    const directCallError = evaluateBindingExpressionSync({
      expression: `${spacedId}()`,
      scope,
      aliases,
    });
    expect(directCallError).toEqual({
      status: "error",
      message: '"My Var" function is not supported',
    });

    // Runtime evaluation resolves against encoded IDs so shadowed aliases return their own values.
    expect(
      evaluateBindingExpressionSync({
        expression: `${globalItemId}.source`,
        scope,
        aliases,
      })
    ).toEqual({ status: "value", value: "global" });

    expect(
      evaluateBindingExpressionSync({
        expression: `${pageItemId}.source`,
        scope,
        aliases,
      })
    ).toEqual({ status: "value", value: "page" });
  });

  test("evaluates valid methods on Promise-backed values and validates resolved types before evaluation", async () => {
    const titleId = encodeDataSourceVariable("async-title");
    const tagsId = encodeDataSourceVariable("async-tags");
    const countId = encodeDataSourceVariable("async-count");
    const scope = {
      [titleId]: Promise.resolve("hello"),
      [tagsId]: Promise.resolve(["design", "web"]),
      [countId]: Promise.resolve(42),
    };
    const aliases = new Map([
      [titleId, "title"],
      [tagsId, "tags"],
      [countId, "count"],
    ]);

    const upperResult = evaluateBindingExpressionSync({
      expression: `${titleId}.toUpperCase()`,
      scope,
      aliases,
    });
    expect(upperResult.status).toBe("pending");
    if (upperResult.status === "pending") {
      await expect(upperResult.promise).resolves.toBe("HELLO");
    }

    const joinResult = evaluateBindingExpressionSync({
      expression: `${tagsId}.join(", ")`,
      scope,
      aliases,
    });
    expect(joinResult.status).toBe("pending");
    if (joinResult.status === "pending") {
      await expect(joinResult.promise).resolves.toBe("design, web");
    }

    const incompatibleResult = evaluateBindingExpressionSync({
      expression: `${countId}.toUpperCase()`,
      scope,
      aliases,
    });
    expect(incompatibleResult.status).toBe("pending");
    if (incompatibleResult.status === "pending") {
      await expect(incompatibleResult.promise).rejects.toThrow(
        '"toUpperCase" function is not supported'
      );
    }
  });

  test("formats error objects, strings, non-error values, and replaces known identifier tokens safely", () => {
    expect(formatEvaluationError(new TypeError("Bad access"))).toBe(
      "Bad access"
    );
    expect(formatEvaluationError("Custom error")).toBe("Custom error");
    expect(formatEvaluationError(404)).toBe("404");

    const shortId = encodeDataSourceVariable("a");
    const longId = encodeDataSourceVariable("ab");
    const dollarAliasId = encodeDataSourceVariable("price");
    const aliases = new Map([
      [shortId, "Alpha"],
      [longId, "Beta"],
      [dollarAliasId, "Price $1 $&"],
    ]);

    // Whole-token matching prevents prefix collisions and inserts $ patterns verbatim.
    expect(
      formatEvaluationError(
        new Error(
          `${shortId} failed while reading ${longId} and ${dollarAliasId}`
        ),
        aliases
      )
    ).toBe("Alpha failed while reading Beta and Price $1 $&");

    // Empty/whitespace strings, null-prototype objects, and throwing coercion/getters fall back safely.
    expect(formatEvaluationError("", aliases)).toBe(
      "Expression evaluation failed"
    );
    expect(formatEvaluationError("   ", aliases)).toBe(
      "Expression evaluation failed"
    );
    expect(formatEvaluationError(Object.create(null), aliases)).toBe(
      "Expression evaluation failed"
    );
    expect(
      formatEvaluationError(
        {
          toString() {
            throw new Error("toString boom");
          },
        },
        aliases
      )
    ).toBe("Expression evaluation failed");
    const brokenError = new Error("ignored");
    Object.defineProperty(brokenError, "message", {
      get() {
        throw new Error("message getter boom");
      },
    });
    expect(formatEvaluationError(brokenError, aliases)).toBe(
      "Expression evaluation failed"
    );
  });

  test("lints shadowed aliases and raw scope identifiers against each variable's own runtime value before and after awaiting", async () => {
    const stringItemId = encodeDataSourceVariable("global-item-str");
    const numberItemId = encodeDataSourceVariable("page-item-num");
    const asyncStringItemId = encodeDataSourceVariable("async-item-str");
    const asyncNumberItemId = encodeDataSourceVariable("async-item-num");

    const scope = {
      [stringItemId]: "hello",
      [numberItemId]: 42,
      [asyncStringItemId]: Promise.resolve("world"),
      [asyncNumberItemId]: Promise.resolve(99),
      rawCount: 7,
      rawTitle: "hi",
      asyncRawCount: Promise.resolve(13),
      asyncRawTitle: Promise.resolve("ready"),
    };
    const aliases = new Map([
      [stringItemId, "item"],
      [numberItemId, "item"],
      [asyncStringItemId, "asyncItem"],
      [asyncNumberItemId, "asyncItem"],
      ["rawCount", "Display Count"],
      ["rawTitle", "Display Title"],
      ["asyncRawCount", "Async Count"],
      ["asyncRawTitle", "Async Title"],
    ]);

    // Shadowed display alias must not overwrite the type of the other internal variable.
    expect(
      evaluateBindingExpressionSync({
        expression: `${stringItemId}.toUpperCase()`,
        scope,
        aliases,
      })
    ).toEqual({ status: "value", value: "HELLO" });

    expect(
      evaluateBindingExpressionSync({
        expression: `${numberItemId}.toUpperCase()`,
        scope,
        aliases,
      })
    ).toEqual({
      status: "error",
      message: '"toUpperCase" function is not supported',
    });

    expect(
      evaluateBindingExpressionSync({
        expression: `${stringItemId}.toUpperCase() + ${numberItemId}`,
        scope,
        aliases,
      })
    ).toEqual({ status: "value", value: "HELLO42" });

    // Async shadowed aliases lint against each variable's own resolved value.
    const asyncStrResult = evaluateBindingExpressionSync({
      expression: `${asyncStringItemId}.toUpperCase()`,
      scope,
      aliases,
    });
    expect(asyncStrResult.status).toBe("pending");
    if (asyncStrResult.status === "pending") {
      await expect(asyncStrResult.promise).resolves.toBe("WORLD");
    }

    const asyncNumResult = evaluateBindingExpressionSync({
      expression: `${asyncNumberItemId}.toUpperCase()`,
      scope,
      aliases,
    });
    expect(asyncNumResult.status).toBe("pending");
    if (asyncNumResult.status === "pending") {
      await expect(asyncNumResult.promise).rejects.toThrow(
        '"toUpperCase" function is not supported'
      );
    }

    // Raw (non-encoded) scope keys with aliases are linted against their own sync and async values.
    expect(
      evaluateBindingExpressionSync({
        expression: "rawCount.toUpperCase()",
        scope,
        aliases,
      })
    ).toEqual({
      status: "error",
      message: '"toUpperCase" function is not supported',
    });

    expect(
      evaluateBindingExpressionSync({
        expression: "rawTitle.toUpperCase()",
        scope,
        aliases,
      })
    ).toEqual({ status: "value", value: "HI" });

    expect(
      evaluateBindingExpressionSync({
        expression: "rawCount()",
        scope,
        aliases,
      })
    ).toEqual({
      status: "error",
      message: '"Display Count" function is not supported',
    });

    const asyncRawNumResult = evaluateBindingExpressionSync({
      expression: "asyncRawCount.toUpperCase()",
      scope,
      aliases,
    });
    expect(asyncRawNumResult.status).toBe("pending");
    if (asyncRawNumResult.status === "pending") {
      await expect(asyncRawNumResult.promise).rejects.toThrow(
        '"toUpperCase" function is not supported'
      );
    }

    const asyncRawStrResult = evaluateBindingExpressionSync({
      expression: "asyncRawTitle.toUpperCase()",
      scope,
      aliases,
    });
    expect(asyncRawStrResult.status).toBe("pending");
    if (asyncRawStrResult.status === "pending") {
      await expect(asyncRawStrResult.promise).resolves.toBe("READY");
    }
  });

  test("handles throwing then getters safely and evaluates nested PromiseLike properties without breaking proxy semantics", async () => {
    const unhandledRejections: unknown[] = [];
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      unhandledRejections.push(event.reason);
    };
    window.addEventListener("unhandledrejection", onUnhandledRejection);

    try {
      const throwingThenable = {
        label: "safe",
        get then() {
          throw new Error("then getter failed");
        },
      };
      let rejectNested!: (reason?: unknown) => void;
      const nestedFailing = new Promise((_resolve, reject) => {
        rejectNested = reject;
      });
      let rejectDiscarded!: (reason?: unknown) => void;
      const discardedNested = new Promise((_resolve, reject) => {
        rejectDiscarded = reject;
      });
      const customThenable: PromiseLike<string> = {
        then(onFulfilled) {
          return Promise.resolve("thenable-value").then(onFulfilled);
        },
      };
      const scope = {
        badThenable: throwingThenable,
        box: {
          pending: Promise.resolve("nested-ok"),
          failing: nestedFailing,
          discarded: discardedNested,
          thenable: customThenable,
          nested: { a: 1 },
        },
        asyncBox: Promise.resolve({
          pending: Promise.resolve("deep-ok"),
        }),
      };
      const aliases = new Map([
        ["badThenable", "badThenable"],
        ["box", "box"],
        ["asyncBox", "asyncBox"],
      ]);

      // Throwing `then` getter does not crash PromiseLike detection or property evaluation.
      expect(
        evaluateBindingExpressionSync({
          expression: "badThenable.label",
          scope,
          aliases,
        })
      ).toEqual({ status: "value", value: "safe" });

      expect(
        evaluateBindingExpressionSync({
          expression: "badThenable.toUpperCase()",
          scope,
          aliases,
        })
      ).toEqual({
        status: "error",
        message: '"toUpperCase" function is not supported',
      });

      expect(
        evaluateBindingExpressionSync({
          expression: "badThenable.then",
          scope,
          aliases,
        })
      ).toEqual({ status: "error", message: "then getter failed" });

      // Nested PromiseLike values reached through object properties resolve cleanly.
      const nestedPending = evaluateBindingExpressionSync({
        expression: "box.pending",
        scope,
        aliases,
      });
      expect(nestedPending.status).toBe("pending");
      if (nestedPending.status === "pending") {
        await expect(nestedPending.promise).resolves.toBe("nested-ok");
      }

      const nestedThenable = evaluateBindingExpressionSync({
        expression: "box.thenable",
        scope,
        aliases,
      });
      expect(nestedThenable.status).toBe("pending");
      if (nestedThenable.status === "pending") {
        await expect(nestedThenable.promise).resolves.toBe("thenable-value");
      }

      const deepPending = evaluateBindingExpressionSync({
        expression: "asyncBox.pending",
        scope,
        aliases,
      });
      expect(deepPending.status).toBe("pending");
      if (deepPending.status === "pending") {
        await expect(deepPending.promise).resolves.toBe("deep-ok");
      }

      // Proxy semantics remain intact for plain nested objects.
      expect(
        evaluateBindingExpressionSync({
          expression: "`${box.nested}`",
          scope,
          aliases,
        })
      ).toEqual({ status: "value", value: '{"a":1}' });

      // Nested rejected Promise propagates cleanly and discarded nested rejections do not cause unhandledrejection.
      const nestedRejected = evaluateBindingExpressionSync({
        expression: "box.failing",
        scope,
        aliases,
      });
      expect(nestedRejected.status).toBe("pending");
      rejectNested(new Error("Nested failure"));
      if (nestedRejected.status === "pending") {
        await expect(nestedRejected.promise).rejects.toThrow("Nested failure");
      }

      const discardedResult = evaluateBindingExpressionSync({
        expression: "box.discarded",
        scope,
        aliases,
      });
      expect(discardedResult.status).toBe("pending");
      rejectDiscarded(new Error("Discarded nested failure"));

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandledRejections).toEqual([]);
    } finally {
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    }
  });

  test("falls back to raw identifier when expression or scope key contains out-of-range encoded code points", () => {
    const scope = {
      plain: 42,
      foo$9999999$: 7,
    };
    const aliases = new Map([
      ["plain", "plain"],
      ["foo$9999999$", "Broken Var"],
    ]);

    // Unrelated valid expression still evaluates when scope contains a malformed encoded key.
    expect(
      evaluateBindingExpressionSync({
        expression: "plain + 1",
        scope,
        aliases,
      })
    ).toEqual({ status: "value", value: 43 });

    // Malformed encoded expression identifier does not throw RangeError and produces a normal Result/lint error.
    const unknownMalformed = evaluateBindingExpressionSync({
      expression: "bar$9999999$()",
      scope,
      aliases,
    });
    expect(unknownMalformed).toEqual({
      status: "error",
      message: '"bar$9999999$" function is not supported',
    });

    // Scope key with out-of-range $<digits>$ falls back to the original key for lint and keeps alias formatting.
    const aliasedMalformed = evaluateBindingExpressionSync({
      expression: "foo$9999999$()",
      scope,
      aliases,
    });
    expect(aliasedMalformed).toEqual({
      status: "error",
      message: '"Broken Var" function is not supported',
    });

    const malformedMethodError = evaluateBindingExpressionSync({
      expression: "foo$9999999$.toUpperCase()",
      scope,
      aliases,
    });
    expect(malformedMethodError).toEqual({
      status: "error",
      message: '"toUpperCase" function is not supported',
    });

    // Evaluating an identifier with an out-of-range $<digits>$ sequence returns a Result error instead of crashing render.
    const unknownReference = evaluateBindingExpressionSync({
      expression: "bar$9999999$",
      scope,
      aliases,
    });
    expect(unknownReference.status).toBe("error");
    if (unknownReference.status === "error") {
      expect(unknownReference.message).toContain("9999999");
    }
  });
});
