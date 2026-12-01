import { describe, expect, test } from "vitest";
import { encodeDataVariableName } from "@webstudio-is/project-build/runtime";
import {
  MAX_EXPAND_ALL_ROWS,
  flattenVariablesTree,
  formatExpressionPath,
  getValueAtSegments,
  resolveSelectedBindingPath,
  updateExpandedIdsForNode,
} from "./binding-data-tree";

describe("formatExpressionPath", () => {
  test("formats root, dot-accessible keys, quoted keys, and numeric array indices", () => {
    expect(formatExpressionPath("collection", [])).toBe("collection");
    expect(formatExpressionPath("collection", ["data", "result", "name"])).toBe(
      "collection.data.result.name"
    );
    expect(formatExpressionPath("collection", ["items", 0, "title"])).toBe(
      "collection.items[0].title"
    );
    expect(
      formatExpressionPath("collection", ["first-name", "with space", "_id"])
    ).toBe('collection["first-name"]["with space"]._id');
    expect(formatExpressionPath("collection", ["m²"])).toBe('collection["m²"]');
  });

  test("encodes variable names with spaces", () => {
    const encoded = encodeDataVariableName("Collection Item");
    expect(formatExpressionPath("Collection Item", ["data", 1, "slug"])).toBe(
      `${encoded}.data[1].slug`
    );
  });
});

describe("flattenVariablesTree", () => {
  const emptyAliases = new Map<string, string>();

  test("returns one root row for undefined, scalar, and empty container roots", () => {
    expect(
      flattenVariablesTree({
        entries: [
          ["collection", undefined],
          ["title", "Example"],
          ["count", 42],
          ["isActive", true],
          ["nullable", null],
          ["emptyObj", {}],
          ["emptyArr", []],
        ],
        aliases: emptyAliases,
        expandedIds: new Set(),
      })
    ).toEqual([
      {
        type: "node",
        id: '["collection"]',
        level: 0,
        label: "collection",
        expressionPath: "collection",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: '["title"]',
        level: 0,
        label: "title",
        expressionPath: "title",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: '["count"]',
        level: 0,
        label: "count",
        expressionPath: "count",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: '["isActive"]',
        level: 0,
        label: "isActive",
        expressionPath: "isActive",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: '["nullable"]',
        level: 0,
        label: "nullable",
        expressionPath: "nullable",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: '["emptyObj"]',
        level: 0,
        label: "emptyObj",
        expressionPath: "emptyObj",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: '["emptyArr"]',
        level: 0,
        label: "emptyArr",
        expressionPath: "emptyArr",
        isExpanded: undefined,
      },
    ]);
  });

  test("flattens expanded object and array children starting at level 0", () => {
    const value = {
      items: [{ name: "First" }, { name: "Second" }],
      meta: { total: 2 },
    };

    const rows = flattenVariablesTree({
      entries: [["collection", value]],
      aliases: emptyAliases,
      expandedIds: new Set([
        '["collection"]',
        '["collection","items"]',
        '["collection","items",0]',
      ]),
    });

    expect(rows).toEqual([
      {
        type: "node",
        id: '["collection"]',
        level: 0,
        label: "collection",
        expressionPath: "collection",
        isExpanded: true,
      },
      {
        type: "node",
        id: '["collection","items"]',
        level: 1,
        label: "items",
        expressionPath: "collection.items",
        isExpanded: true,
      },
      {
        type: "node",
        id: '["collection","items",0]',
        level: 2,
        label: "[0]",
        expressionPath: "collection.items[0]",
        isExpanded: true,
      },
      {
        type: "node",
        id: '["collection","items",0,"name"]',
        level: 3,
        label: "name",
        expressionPath: "collection.items[0].name",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: '["collection","items",1]',
        level: 2,
        label: "[1]",
        expressionPath: "collection.items[1]",
        isExpanded: false,
      },
      {
        type: "node",
        id: '["collection","meta"]',
        level: 1,
        label: "meta",
        expressionPath: "collection.meta",
        isExpanded: false,
      },
    ]);
  });

  test("paginates large arrays and objects with show-more rows", () => {
    const largeArray = Array.from({ length: 150 }, (_, index) => index);
    const initialRows = flattenVariablesTree({
      entries: [["list", largeArray]],
      aliases: emptyAliases,
      expandedIds: new Set(['["list"]']),
    });

    const nodeRows = initialRows.filter((row) => row.type === "node");
    const showMoreRow = initialRows.find((row) => row.type === "show-more");

    // Root row + 100 visible items
    expect(nodeRows).toHaveLength(101);
    expect(showMoreRow).toEqual({
      type: "show-more",
      id: '["list"]:show-more',
      parentId: '["list"]',
      level: 1,
    });

    const expandedRows = flattenVariablesTree({
      entries: [["list", largeArray]],
      aliases: emptyAliases,
      expandedIds: new Set(['["list"]']),
      visibleRanges: new Map([['["list"]', { start: 0, end: 200 }]]),
    });
    expect(expandedRows).toHaveLength(151);
    expect(expandedRows.some((row) => row.type === "show-more")).toBe(false);

    const largeObject = Object.fromEntries(
      Array.from({ length: 150 }, (_, index) => [`item${index}`, index])
    );
    const objectRows = flattenVariablesTree({
      entries: [["items", largeObject]],
      aliases: emptyAliases,
      expandedIds: new Set(['["items"]']),
    });
    expect(objectRows.filter((row) => row.type === "node")).toHaveLength(101);
    expect(objectRows.at(-1)).toMatchObject({
      type: "show-more",
      level: 1,
    });
  });

  test("caps deep nesting and prevents infinite loops on circular references", () => {
    const circular: Record<string, unknown> = { name: "root" };
    circular.self = circular;

    const circularRows = flattenVariablesTree({
      entries: [["circ", circular]],
      aliases: emptyAliases,
      expandedIds: new Set(['["circ"]', '["circ","self"]']),
    });
    const selfRow = circularRows.find(
      (row) => row.type === "node" && row.id === '["circ","self"]'
    );
    expect(selfRow).toMatchObject({
      type: "node",
      level: 1,
      expressionPath: "circ.self",
      isExpanded: undefined,
    });

    let deep: Record<string, unknown> = { leaf: "end" };
    const expandedIds = new Set<string>(['["deep"]']);
    const segments: string[] = [];
    for (let depth = 0; depth < 60; depth += 1) {
      deep = { child: deep };
      segments.push("child");
      expandedIds.add(JSON.stringify(["deep", ...segments]));
    }

    const deepRows = flattenVariablesTree({
      entries: [["deep", deep]],
      aliases: emptyAliases,
      expandedIds,
    });
    const maxLevel = Math.max(
      ...deepRows.filter((row) => row.type === "node").map((row) => row.level)
    );
    expect(maxLevel).toBe(50);
  });

  test("materializes sparse array holes as leaf child rows", () => {
    const sparse: Array<string | undefined> = [];
    sparse[0] = "first";
    sparse[2] = "third";

    expect(
      flattenVariablesTree({
        entries: [["sparse", sparse]],
        aliases: emptyAliases,
        expandedIds: new Set(['["sparse"]']),
      })
    ).toEqual([
      {
        type: "node",
        id: '["sparse"]',
        level: 0,
        label: "sparse",
        expressionPath: "sparse",
        isExpanded: true,
      },
      {
        type: "node",
        id: '["sparse",0]',
        level: 1,
        label: "[0]",
        expressionPath: "sparse[0]",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: '["sparse",1]',
        level: 1,
        label: "[1]",
        expressionPath: "sparse[1]",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: '["sparse",2]',
        level: 1,
        label: "[2]",
        expressionPath: "sparse[2]",
        isExpanded: undefined,
      },
    ]);
  });

  test("guards throwing property and index getters during child slicing", () => {
    const objWithThrowingGetter: Record<string, unknown> = { safe: "ok" };
    Object.defineProperty(objWithThrowingGetter, "broken", {
      enumerable: true,
      get() {
        throw new Error("boom");
      },
    });
    const arrWithThrowingGetter: unknown[] = ["ok"];
    Object.defineProperty(arrWithThrowingGetter, 1, {
      enumerable: true,
      get() {
        throw new Error("index boom");
      },
    });

    const rows = flattenVariablesTree({
      entries: [
        ["obj", objWithThrowingGetter],
        ["arr", arrWithThrowingGetter],
      ],
      aliases: emptyAliases,
      expandedIds: new Set(['["obj"]', '["arr"]']),
    });

    expect(rows).toEqual([
      {
        type: "node",
        id: '["obj"]',
        level: 0,
        label: "obj",
        expressionPath: "obj",
        isExpanded: true,
      },
      {
        type: "node",
        id: '["obj","safe"]',
        level: 1,
        label: "safe",
        expressionPath: "obj.safe",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: '["obj","broken"]',
        level: 1,
        label: "broken",
        expressionPath: "obj.broken",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: '["arr"]',
        level: 0,
        label: "arr",
        expressionPath: "arr",
        isExpanded: true,
      },
      {
        type: "node",
        id: '["arr",0]',
        level: 1,
        label: "[0]",
        expressionPath: "arr[0]",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: '["arr",1]',
        level: 1,
        label: "[1]",
        expressionPath: "arr[1]",
        isExpanded: undefined,
      },
    ]);
  });
});

describe("resolveSelectedBindingPath", () => {
  const sampleValue = {
    search: {
      query: "hello",
      tag: ["first", "second"],
      "with-dash": { nested: 42 },
    },
  };

  test("resolves static dot and bracket paths against the active variable value", () => {
    expect(
      resolveSelectedBindingPath({
        expression: "system.search.tag[1]",
        variableId: "system",
        value: sampleValue,
      })
    ).toEqual({
      nodeId: '["search","tag",1]',
      ancestorIds: ["[]", '["search"]', '["search","tag"]'],
      visibleRanges: new Map(),
    });

    expect(
      resolveSelectedBindingPath({
        expression: 'system.search["with-dash"].nested',
        variableId: "system",
        value: sampleValue,
      })
    ).toEqual({
      nodeId: '["search","with-dash","nested"]',
      ancestorIds: ["[]", '["search"]', '["search","with-dash"]'],
      visibleRanges: new Map(),
    });
  });

  test("returns undefined for non-static, mismatched, or missing paths", () => {
    expect(
      resolveSelectedBindingPath({
        expression: 'system.search.query + "!"',
        variableId: "system",
        value: sampleValue,
      })
    ).toBeUndefined();
    expect(
      resolveSelectedBindingPath({
        expression: "system.search.tag[index]",
        variableId: "system",
        value: sampleValue,
      })
    ).toBeUndefined();
    expect(
      resolveSelectedBindingPath({
        expression: "other.search.query",
        variableId: "system",
        value: sampleValue,
      })
    ).toBeUndefined();
    expect(
      resolveSelectedBindingPath({
        expression: "system.search.tag[99]",
        variableId: "system",
        value: sampleValue,
      })
    ).toBeUndefined();
  });

  test("matches display alias and shadowed variable IDs when aliases are provided", () => {
    const aliases = new Map([
      ["$ws$system", "system"],
      ["$ws$dataSource$pageSystem", "system"],
      ["$ws$dataSource$title", "title"],
    ]);

    expect(
      resolveSelectedBindingPath({
        expression: "system.search.query",
        variableId: "$ws$dataSource$pageSystem",
        aliases,
        value: sampleValue,
      })
    ).toEqual({
      nodeId: '["search","query"]',
      ancestorIds: ["[]", '["search"]'],
      visibleRanges: new Map(),
    });

    expect(
      resolveSelectedBindingPath({
        expression: "$ws$system.search.query",
        variableId: "$ws$dataSource$pageSystem",
        aliases,
        value: sampleValue,
      })
    ).toEqual({
      nodeId: '["search","query"]',
      ancestorIds: ["[]", '["search"]'],
      visibleRanges: new Map(),
    });

    expect(
      resolveSelectedBindingPath({
        expression: "$ws$dataSource$title.search.query",
        variableId: "$ws$dataSource$pageSystem",
        aliases,
        value: sampleValue,
      })
    ).toBeUndefined();
  });

  test("matches encoded display aliases with spaces and digits and reveals nested/paginated descendants", () => {
    const collectionValue = {
      items: Array.from({ length: 150 }, (_, index) => ({
        slug: `item-${index}`,
      })),
    };
    const aliases = new Map([
      ["$ws$dataSource$collectionItem", "Collection Item"],
      ["$ws$dataSource$item2", "Item 2"],
    ]);

    const selection = resolveSelectedBindingPath({
      expression: formatExpressionPath("Collection Item", [
        "items",
        120,
        "slug",
      ]),
      variableId: "$ws$dataSource$collectionItem",
      aliases,
      value: collectionValue,
    });

    expect(selection).toEqual({
      nodeId: '["items",120,"slug"]',
      ancestorIds: ["[]", '["items"]', '["items",120]'],
      visibleRanges: new Map([['["items"]', { start: 100, end: 200 }]]),
    });

    const toVariableExpandedIds = (
      variableId: string,
      ancestorIds: ReadonlyArray<string>
    ) =>
      new Set(
        ancestorIds.map((ancestorId) =>
          JSON.stringify([
            variableId,
            ...(JSON.parse(ancestorId) as Array<string | number>),
          ])
        )
      );
    const toVariableVisibleRanges = (
      variableId: string,
      ranges: ReadonlyMap<string, { start: number; end: number }>
    ) =>
      new Map(
        Array.from(ranges, ([rangeKey, range]) => [
          JSON.stringify([
            variableId,
            ...(JSON.parse(rangeKey) as Array<string | number>),
          ]),
          range,
        ])
      );

    const rows = flattenVariablesTree({
      entries: [["$ws$dataSource$collectionItem", collectionValue]],
      aliases,
      expandedIds: toVariableExpandedIds(
        "$ws$dataSource$collectionItem",
        selection!.ancestorIds
      ),
      visibleRanges: toVariableVisibleRanges(
        "$ws$dataSource$collectionItem",
        selection!.visibleRanges
      ),
    });

    expect(
      rows.find(
        (row) =>
          row.type === "node" &&
          row.id === '["$ws$dataSource$collectionItem","items",120,"slug"]'
      )
    ).toMatchObject({
      type: "node",
      id: '["$ws$dataSource$collectionItem","items",120,"slug"]',
      expressionPath: `${encodeDataVariableName(
        "Collection Item"
      )}.items[120].slug`,
    });

    expect(
      resolveSelectedBindingPath({
        expression: formatExpressionPath("Item 2", ["items", 0, "slug"]),
        variableId: "$ws$dataSource$item2",
        aliases,
        value: collectionValue,
      })
    ).toEqual({
      nodeId: '["items",0,"slug"]',
      ancestorIds: ["[]", '["items"]', '["items",0]'],
      visibleRanges: new Map(),
    });
  });

  test("resolves bounded visibleRanges for array and object paths beyond the first page and reveals them in flattenVariablesTree", () => {
    const emptyAliases = new Map<string, string>();
    const toVariableExpandedIds = (
      variableId: string,
      ancestorIds: ReadonlyArray<string>
    ) =>
      new Set(
        ancestorIds.map((ancestorId) =>
          JSON.stringify([
            variableId,
            ...(JSON.parse(ancestorId) as Array<string | number>),
          ])
        )
      );
    const toVariableVisibleRanges = (
      variableId: string,
      ranges: ReadonlyMap<string, { start: number; end: number }>
    ) =>
      new Map(
        Array.from(ranges, ([rangeKey, range]) => [
          JSON.stringify([
            variableId,
            ...(JSON.parse(rangeKey) as Array<string | number>),
          ]),
          range,
        ])
      );

    const listValue = Array.from({ length: 150 }, (_, index) => ({
      title: `Item ${index}`,
    }));
    const listSelection = resolveSelectedBindingPath({
      expression: "list[120].title",
      variableId: "list",
      value: listValue,
    });
    expect(listSelection).toEqual({
      nodeId: '[120,"title"]',
      ancestorIds: ["[]", "[120]"],
      visibleRanges: new Map([["[]", { start: 100, end: 200 }]]),
    });

    const listRows = flattenVariablesTree({
      entries: [["list", listValue]],
      aliases: emptyAliases,
      expandedIds: toVariableExpandedIds("list", listSelection!.ancestorIds),
      visibleRanges: toVariableVisibleRanges(
        "list",
        listSelection!.visibleRanges
      ),
    });
    expect(
      listRows.find(
        (row) => row.type === "node" && row.id === '["list",120,"title"]'
      )
    ).toMatchObject({
      type: "node",
      id: '["list",120,"title"]',
      expressionPath: "list[120].title",
    });

    const objectValue = {
      items: Object.fromEntries(
        Array.from({ length: 150 }, (_, index) => [`key${index}`, index])
      ),
    };
    const objectSelection = resolveSelectedBindingPath({
      expression: "record.items.key125",
      variableId: "record",
      value: objectValue,
    });
    expect(objectSelection).toEqual({
      nodeId: '["items","key125"]',
      ancestorIds: ["[]", '["items"]'],
      visibleRanges: new Map([['["items"]', { start: 100, end: 200 }]]),
    });

    const objectRows = flattenVariablesTree({
      entries: [["record", objectValue]],
      aliases: emptyAliases,
      expandedIds: toVariableExpandedIds(
        "record",
        objectSelection!.ancestorIds
      ),
      visibleRanges: toVariableVisibleRanges(
        "record",
        objectSelection!.visibleRanges
      ),
    });
    expect(
      objectRows.find(
        (row) => row.type === "node" && row.id === '["record","items","key125"]'
      )
    ).toMatchObject({
      type: "node",
      id: '["record","items","key125"]',
      expressionPath: "record.items.key125",
    });
  });

  test("reveals only a bounded window around a sparse high-index array path", () => {
    const sparse: unknown[] = [];
    sparse[99999] = { title: "Deep item" };

    const selection = resolveSelectedBindingPath({
      expression: "list[99999].title",
      variableId: "list",
      value: sparse,
    });
    expect(selection).toEqual({
      nodeId: '[99999,"title"]',
      ancestorIds: ["[]", "[99999]"],
      visibleRanges: new Map([["[]", { start: 99900, end: 100000 }]]),
    });

    const rows = flattenVariablesTree({
      entries: [["list", sparse]],
      aliases: new Map(),
      expandedIds: new Set(['["list"]', '["list",99999]']),
      visibleRanges: new Map([['["list"]', { start: 99900, end: 100000 }]]),
    });
    expect(rows[1]).toEqual({
      type: "show-previous",
      id: '["list"]:show-previous',
      parentId: '["list"]',
      level: 1,
    });
    expect(rows).toHaveLength(103);
    expect(
      rows.find(
        (row) => row.type === "node" && row.id === '["list",99999,"title"]'
      )
    ).toMatchObject({
      type: "node",
      id: '["list",99999,"title"]',
      expressionPath: "list[99999].title",
    });
  });

  test("returns undefined when path resolution encounters a throwing getter", () => {
    const obj: Record<string, unknown> = {};
    Object.defineProperty(obj, "broken", {
      enumerable: true,
      get() {
        throw new Error("boom");
      },
    });
    const arr: unknown[] = [];
    Object.defineProperty(arr, 0, {
      enumerable: true,
      get() {
        throw new Error("index boom");
      },
    });

    expect(
      resolveSelectedBindingPath({
        expression: "data.broken.nested",
        variableId: "data",
        value: obj,
      })
    ).toBeUndefined();
    expect(
      resolveSelectedBindingPath({
        expression: "list[0].title",
        variableId: "list",
        value: arr,
      })
    ).toBeUndefined();
  });
});

describe("getValueAtSegments", () => {
  test("returns nested values and returns undefined when a getter throws", () => {
    const obj: Record<string, unknown> = { ok: { value: 42 } };
    Object.defineProperty(obj, "broken", {
      enumerable: true,
      get() {
        throw new Error("boom");
      },
    });

    expect(getValueAtSegments(obj, ["ok", "value"])).toBe(42);
    expect(getValueAtSegments(obj, ["broken", "nested"])).toBeUndefined();
  });
});

describe("updateExpandedIdsForNode", () => {
  test("expands and collapses all descendants while preserving sibling expansion", () => {
    const entries: Array<[string, unknown]> = [
      [
        "root",
        {
          a: { b: { c: 1 } },
          d: { e: 2 },
        },
      ],
      ["other", { x: 1 }],
    ];
    const expanded = updateExpandedIdsForNode({
      previous: new Set(['["other"]']),
      entries,
      visibleRanges: new Map(),
      id: '["root"]',
      expanded: true,
      all: true,
    });
    expect(expanded).toEqual(
      new Set([
        '["other"]',
        '["root"]',
        '["root","a"]',
        '["root","a","b"]',
        '["root","d"]',
      ])
    );

    const collapsed = updateExpandedIdsForNode({
      previous: expanded,
      entries,
      visibleRanges: new Map(),
      id: '["root"]',
      expanded: false,
      all: true,
    });
    expect(collapsed).toEqual(new Set(['["other"]']));
  });

  test("handles circular references and large paginated collections safely", () => {
    const circular: Record<string, unknown> = { child: {} };
    circular.self = circular;
    const circularExpanded = updateExpandedIdsForNode({
      previous: new Set(),
      entries: [["circ", circular]],
      visibleRanges: new Map(),
      id: '["circ"]',
      expanded: true,
      all: true,
    });
    expect(circularExpanded.has('["circ"]')).toBe(true);
    expect(circularExpanded.has('["circ","self"]')).toBe(false);

    const sparse: Array<Record<string, unknown>> = [];
    sparse[99999] = { nested: { ok: true } };
    sparse[0] = { nested: { ok: true } };
    const sparseExpanded = updateExpandedIdsForNode({
      previous: new Set(),
      entries: [["list", sparse]],
      visibleRanges: new Map([['["list"]', { start: 99900, end: 100000 }]]),
      id: '["list"]',
      expanded: true,
      all: true,
    });
    expect(sparseExpanded.has('["list"]')).toBe(true);
    expect(sparseExpanded.has('["list",99999]')).toBe(true);
    expect(sparseExpanded.has('["list",99999,"nested"]')).toBe(true);
    expect(sparseExpanded.has('["list",0]')).toBe(false);
    expect(sparseExpanded.size).toBeLessThanOrEqual(MAX_EXPAND_ALL_ROWS);
  });

  test("preserves single-node expand and collapse when all is false", () => {
    const entries: Array<[string, unknown]> = [
      ["root", { a: { b: 1 } }],
      ["other", { x: 2 }],
    ];
    const expanded = updateExpandedIdsForNode({
      previous: new Set(['["other"]']),
      entries,
      visibleRanges: new Map(),
      id: '["root"]',
      expanded: true,
      all: false,
    });
    expect(expanded).toEqual(new Set(['["other"]', '["root"]']));

    const collapsed = updateExpandedIdsForNode({
      previous: expanded,
      entries,
      visibleRanges: new Map(),
      id: '["root"]',
      expanded: false,
      all: false,
    });
    expect(collapsed).toEqual(new Set(['["other"]']));
  });

  test("caps expand-all at MAX_EXPAND_ALL_ROWS fairly across siblings via BFS", () => {
    const buildDeepBranch = (prefix: string, depth: number) => {
      const root: Record<string, unknown> = {};
      let current = root;
      for (let level = 0; level < depth; level += 1) {
        const next: Record<string, unknown> = { leaf: `${prefix}-${level}` };
        current[`lvl${level}`] = next;
        current = next;
      }
      return root;
    };

    const wideRoot: Record<string, unknown> = {};
    for (let index = 0; index < 30; index += 1) {
      wideRoot[`branch${index}`] = buildDeepBranch(`b${index}`, 45);
    }

    const expanded = updateExpandedIdsForNode({
      previous: new Set(),
      entries: [["wide", wideRoot]],
      visibleRanges: new Map(),
      id: '["wide"]',
      expanded: true,
      all: true,
    });

    const rows = flattenVariablesTree({
      entries: [["wide", wideRoot]],
      aliases: new Map(),
      expandedIds: expanded,
    });
    expect(rows.length).toBeLessThanOrEqual(MAX_EXPAND_ALL_ROWS);
    expect(rows.length).toBe(999);
    // BFS expands all top-level siblings before exhausting the budget in branch0.
    for (let index = 0; index < 30; index += 1) {
      expect(expanded.has(JSON.stringify(["wide", `branch${index}`]))).toBe(
        true
      );
    }
  });

  test("caps rendered rows within MAX_EXPAND_ALL_ROWS on a wide nested tree (100x100x100)", () => {
    const scalarChildren: Record<string, number> = {};
    for (let s = 0; s < 100; s += 1) {
      scalarChildren[`scalar${s}`] = s;
    }
    const nestedObjects: Record<string, Record<string, number>> = {};
    for (let n = 0; n < 100; n += 1) {
      nestedObjects[`nested${n}`] = scalarChildren;
    }
    const wideTree: Record<string, Record<string, Record<string, number>>> = {};
    for (let p = 0; p < 100; p += 1) {
      wideTree[`parent${p}`] = nestedObjects;
    }

    const entries: Array<[string, unknown]> = [["wide", wideTree]];
    const expanded = updateExpandedIdsForNode({
      previous: new Set(),
      entries,
      visibleRanges: new Map(),
      id: '["wide"]',
      expanded: true,
      all: true,
    });

    const rows = flattenVariablesTree({
      entries,
      aliases: new Map(),
      expandedIds: expanded,
    });
    expect(rows.length).toBeLessThanOrEqual(MAX_EXPAND_ALL_ROWS);
    expect(rows.length).toBeGreaterThan(100);
    expect(expanded.has('["wide"]')).toBe(true);
  });

  test("guards throwing getters when resolving target node or expanding children", () => {
    const root: Record<string, unknown> = {
      safe: { child: { leaf: 1 } },
    };
    Object.defineProperty(root, "broken", {
      enumerable: true,
      get() {
        throw new Error("boom");
      },
    });

    const previous = new Set(['["existing"]']);
    expect(
      updateExpandedIdsForNode({
        previous,
        entries: [["root", root]],
        visibleRanges: new Map(),
        id: '["root","broken"]',
        expanded: true,
        all: true,
      })
    ).toEqual(previous);

    const expandedFromRoot = updateExpandedIdsForNode({
      previous: new Set(),
      entries: [["root", root]],
      visibleRanges: new Map(),
      id: '["root"]',
      expanded: true,
      all: true,
    });
    expect(expandedFromRoot).toEqual(
      new Set(['["root"]', '["root","safe"]', '["root","safe","child"]'])
    );
  });

  test("accounts for already-expanded descendants behind a single-collapsed ancestor (shape 1)", () => {
    const makeScalars = () =>
      Object.fromEntries(
        Array.from({ length: 100 }, (_, index) => [`s${index}`, index])
      );
    const a: Record<string, Record<string, number>> = {};
    for (let index = 0; index < 20; index += 1) {
      a[`b${index}`] = makeScalars();
    }
    const entries: Array<[string, unknown]> = [["root", { a }]];

    // Pre-expand root, a, and b0..b19, then single-collapse a (leaving b0..b19 in set).
    let expanded = new Set<string>(['["root"]', '["root","a"]']);
    for (let index = 0; index < 20; index += 1) {
      expanded.add(JSON.stringify(["root", "a", `b${index}`]));
    }
    expanded = updateExpandedIdsForNode({
      previous: expanded,
      entries,
      visibleRanges: new Map(),
      id: '["root","a"]',
      expanded: false,
      all: false,
    });
    expect(expanded.has('["root","a"]')).toBe(false);
    expect(expanded.has('["root","a","b0"]')).toBe(true);

    // All-expanding `a` would reveal 2021 rows (> MAX_EXPAND_ALL_ROWS), so `a` stays collapsed.
    const afterAllExpand = updateExpandedIdsForNode({
      previous: expanded,
      entries,
      visibleRanges: new Map(),
      id: '["root","a"]',
      expanded: true,
      all: true,
    });
    const rows = flattenVariablesTree({
      entries,
      aliases: new Map(),
      expandedIds: afterAllExpand,
    });
    expect(rows.length).toBeLessThanOrEqual(MAX_EXPAND_ALL_ROWS);
    expect(afterAllExpand.has('["root","a"]')).toBe(false);

    // When only b0..b4 are pre-expanded behind collapsed `a`, revealing `a` fits
    // within budget and BFS expands b5..b8 up to MAX_EXPAND_ALL_ROWS.
    const partialPrevious = new Set<string>(['["root"]']);
    for (let index = 0; index < 5; index += 1) {
      partialPrevious.add(JSON.stringify(["root", "a", `b${index}`]));
    }
    const partialExpanded = updateExpandedIdsForNode({
      previous: partialPrevious,
      entries,
      visibleRanges: new Map(),
      id: '["root","a"]',
      expanded: true,
      all: true,
    });
    const partialRows = flattenVariablesTree({
      entries,
      aliases: new Map(),
      expandedIds: partialExpanded,
    });
    expect(partialExpanded.has('["root","a"]')).toBe(true);
    expect(partialExpanded.has('["root","a","b8"]')).toBe(true);
    expect(partialExpanded.has('["root","a","b9"]')).toBe(false);
    expect(partialRows.length).toBeLessThanOrEqual(MAX_EXPAND_ALL_ROWS);
  });

  test("accounts for deeper already-expanded branches reached after shallower siblings (shape 2)", () => {
    const makeScalars = () =>
      Object.fromEntries(
        Array.from({ length: 100 }, (_, index) => [`s${index}`, index])
      );
    const buildShape2 = (aCount: number) => {
      const root: Record<string, unknown> = {};
      for (let index = 0; index < 9; index += 1) {
        root[`b${index}`] = makeScalars();
      }
      const a: Record<string, Record<string, number>> = {};
      for (let index = 0; index < aCount; index += 1) {
        a[`a${index}`] = makeScalars();
      }
      root.a = a;
      return root;
    };

    // Exact shape (2): b0..b8 (100 each) + a with a0..a9 (100 each) already expanded.
    const exactRoot = buildShape2(10);
    const exactEntries: Array<[string, unknown]> = [["root", exactRoot]];
    const exactPrevious = new Set<string>(['["root"]', '["root","a"]']);
    for (let index = 0; index < 10; index += 1) {
      exactPrevious.add(JSON.stringify(["root", "a", `a${index}`]));
    }
    const exactExpanded = updateExpandedIdsForNode({
      previous: exactPrevious,
      entries: exactEntries,
      visibleRanges: new Map(),
      id: '["root"]',
      expanded: true,
      all: true,
    });
    expect(exactExpanded).toEqual(exactPrevious);

    // Budget-fitting variant: a has a0..a7 (819 rows <= MAX_EXPAND_ALL_ROWS),
    // so all-expanding root fits b0 (919 rows) and stops before b1.
    const boundedRoot = buildShape2(8);
    const boundedEntries: Array<[string, unknown]> = [["root", boundedRoot]];
    const boundedPrevious = new Set<string>(['["root"]', '["root","a"]']);
    for (let index = 0; index < 8; index += 1) {
      boundedPrevious.add(JSON.stringify(["root", "a", `a${index}`]));
    }
    const boundedExpanded = updateExpandedIdsForNode({
      previous: boundedPrevious,
      entries: boundedEntries,
      visibleRanges: new Map(),
      id: '["root"]',
      expanded: true,
      all: true,
    });
    const boundedRows = flattenVariablesTree({
      entries: boundedEntries,
      aliases: new Map(),
      expandedIds: boundedExpanded,
    });
    expect(boundedRows.length).toBeLessThanOrEqual(MAX_EXPAND_ALL_ROWS);
    expect(boundedExpanded.has('["root","b0"]')).toBe(true);
    expect(boundedExpanded.has('["root","b1"]')).toBe(false);
  });

  test("preserves DAG sharing semantics across sibling branches during expand-all", () => {
    const shared = { nested: { leaf: 1 } };
    const entries: Array<[string, unknown]> = [
      ["root", { first: shared, second: shared }],
    ];
    const expanded = updateExpandedIdsForNode({
      previous: new Set(),
      entries,
      visibleRanges: new Map(),
      id: '["root"]',
      expanded: true,
      all: true,
    });
    expect(expanded).toEqual(
      new Set([
        '["root"]',
        '["root","first"]',
        '["root","first","nested"]',
        '["root","second"]',
        '["root","second","nested"]',
      ])
    );
  });
});
