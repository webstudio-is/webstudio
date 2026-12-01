import { describe, expect, test } from "vitest";
import { encodeDataVariableName } from "@webstudio-is/project-build/runtime";
import {
  MAX_EXPAND_ALL_NODES,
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
      expressionPath: `${encodeDataVariableName("Collection Item")}.items[120].slug`,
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
    expect(sparseExpanded.size).toBeLessThanOrEqual(MAX_EXPAND_ALL_NODES);
  });

  test("caps expand-all at MAX_EXPAND_ALL_NODES fairly across siblings via BFS", () => {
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

    expect(expanded.size).toBe(MAX_EXPAND_ALL_NODES);
    // BFS expands all top-level siblings before exhausting the budget in branch0.
    for (let index = 0; index < 30; index += 1) {
      expect(expanded.has(JSON.stringify(["wide", `branch${index}`]))).toBe(
        true
      );
    }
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
});
