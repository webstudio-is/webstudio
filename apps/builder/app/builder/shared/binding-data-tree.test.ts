import { describe, expect, test } from "vitest";
import { encodeDataVariableName } from "@webstudio-is/project-build/runtime";
import {
  MAX_EXPAND_ALL_NODES,
  flattenBindingTree,
  formatExpressionPath,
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

describe("flattenBindingTree", () => {
  test("returns one selectable root row for undefined, scalar, and empty container roots", () => {
    expect(
      flattenBindingTree({
        variableName: "collection",
        value: undefined,
        expandedIds: new Set(["[]"]),
      })
    ).toEqual([
      {
        type: "node",
        id: "[]",
        level: 0,
        label: "collection",
        valueSummary: "No value available",
        expressionPath: "collection",
        isExpanded: undefined,
      },
    ]);
    expect(
      flattenBindingTree({
        variableName: "collection",
        value: undefined,
        expandedIds: new Set(["[]"]),
        isLoading: true,
      })
    ).toEqual([
      {
        type: "node",
        id: "[]",
        level: 0,
        label: "collection",
        valueSummary: "Loading...",
        expressionPath: "collection",
        isExpanded: undefined,
      },
    ]);
    expect(
      flattenBindingTree({
        variableName: "title",
        value: "Example",
        expandedIds: new Set(["[]"]),
      })
    ).toEqual([
      {
        type: "node",
        id: "[]",
        level: 0,
        valueSummary: '"Example"',
        expressionPath: "title",
        isExpanded: undefined,
      },
    ]);
    expect(
      flattenBindingTree({
        variableName: "count",
        value: 42,
        expandedIds: new Set(["[]"]),
      })
    ).toEqual([
      {
        type: "node",
        id: "[]",
        level: 0,
        valueSummary: "42",
        expressionPath: "count",
        isExpanded: undefined,
      },
    ]);
    expect(
      flattenBindingTree({
        variableName: "isActive",
        value: true,
        expandedIds: new Set(["[]"]),
      })
    ).toEqual([
      {
        type: "node",
        id: "[]",
        level: 0,
        valueSummary: "true",
        expressionPath: "isActive",
        isExpanded: undefined,
      },
    ]);
    expect(
      flattenBindingTree({
        variableName: "nullable",
        value: null,
        expandedIds: new Set(["[]"]),
      })
    ).toEqual([
      {
        type: "node",
        id: "[]",
        level: 0,
        valueSummary: "null",
        expressionPath: "nullable",
        isExpanded: undefined,
      },
    ]);
    expect(
      flattenBindingTree({
        variableName: "emptyObj",
        value: {},
        expandedIds: new Set(["[]"]),
      })
    ).toEqual([
      {
        type: "node",
        id: "[]",
        level: 0,
        label: "emptyObj",
        valueSummary: "Object",
        expressionPath: "emptyObj",
        isExpanded: undefined,
      },
    ]);
    expect(
      flattenBindingTree({
        variableName: "emptyArr",
        value: [],
        expandedIds: new Set(["[]"]),
      })
    ).toEqual([
      {
        type: "node",
        id: "[]",
        level: 0,
        label: "emptyArr",
        valueSummary: "Array (0)",
        expressionPath: "emptyArr",
        isExpanded: undefined,
      },
    ]);
  });

  test("omits root row and flattens object and array children starting at level 0", () => {
    const value = {
      items: [{ name: "First" }, { name: "Second" }],
      meta: { total: 2 },
    };

    const rows = flattenBindingTree({
      variableName: "collection",
      value,
      expandedIds: new Set(["[]", '["items"]', '["items",0]']),
    });

    expect(rows).toEqual([
      {
        type: "node",
        id: '["items"]',
        level: 0,
        label: "items",
        valueSummary: "Array (2)",
        expressionPath: "collection.items",
        isExpanded: true,
      },
      {
        type: "node",
        id: '["items",0]',
        level: 1,
        label: "[0]",
        valueSummary: "Object",
        expressionPath: "collection.items[0]",
        isExpanded: true,
      },
      {
        type: "node",
        id: '["items",0,"name"]',
        level: 2,
        label: "name",
        valueSummary: '"First"',
        expressionPath: "collection.items[0].name",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: '["items",1]',
        level: 1,
        label: "[1]",
        valueSummary: "Object",
        expressionPath: "collection.items[1]",
        isExpanded: false,
      },
      {
        type: "node",
        id: '["meta"]',
        level: 0,
        label: "meta",
        valueSummary: "Object",
        expressionPath: "collection.meta",
        isExpanded: false,
      },
    ]);
  });

  test("paginates large arrays and objects with show-more rows", () => {
    const largeArray = Array.from({ length: 150 }, (_, index) => index);
    const initialRows = flattenBindingTree({
      variableName: "list",
      value: largeArray,
      expandedIds: new Set(["[]"]),
    });

    const nodeRows = initialRows.filter((row) => row.type === "node");
    const showMoreRow = initialRows.find((row) => row.type === "show-more");

    // 100 visible items without root row
    expect(nodeRows).toHaveLength(100);
    expect(showMoreRow).toEqual({
      type: "show-more",
      id: "[]:show-more",
      parentId: "[]",
      level: 0,
    });

    const expandedRows = flattenBindingTree({
      variableName: "list",
      value: largeArray,
      expandedIds: new Set(["[]"]),
      visibleRanges: new Map([["[]", { start: 0, end: 200 }]]),
    });
    expect(expandedRows).toHaveLength(150);
    expect(expandedRows.some((row) => row.type === "show-more")).toBe(false);

    const largeObject = Object.fromEntries(
      Array.from({ length: 150 }, (_, index) => [`item${index}`, index])
    );
    const objectRows = flattenBindingTree({
      variableName: "items",
      value: largeObject,
      expandedIds: new Set(["[]"]),
    });
    expect(objectRows.filter((row) => row.type === "node")).toHaveLength(100);
    expect(objectRows.at(-1)).toMatchObject({
      type: "show-more",
      level: 0,
    });
  });

  test("caps deep nesting and prevents infinite loops on circular references", () => {
    const circular: Record<string, unknown> = { name: "root" };
    circular.self = circular;

    const circularRows = flattenBindingTree({
      variableName: "circ",
      value: circular,
      expandedIds: new Set(["[]", '["self"]']),
    });
    const selfRow = circularRows.find(
      (row) => row.type === "node" && row.id === '["self"]'
    );
    expect(selfRow).toMatchObject({
      type: "node",
      level: 0,
      expressionPath: "circ.self",
      isExpanded: undefined,
    });

    let deep: Record<string, unknown> = { leaf: "end" };
    const expandedIds = new Set<string>(["[]"]);
    const segments: string[] = [];
    for (let depth = 0; depth < 60; depth += 1) {
      deep = { child: deep };
      segments.push("child");
      expandedIds.add(JSON.stringify(segments));
    }

    const deepRows = flattenBindingTree({
      variableName: "deep",
      value: deep,
      expandedIds,
    });
    const maxLevel = Math.max(
      ...deepRows.filter((row) => row.type === "node").map((row) => row.level)
    );
    expect(maxLevel).toBe(49);
  });

  test("materializes sparse array holes as undefined-valued child rows", () => {
    const sparse: Array<string | undefined> = [];
    sparse[0] = "first";
    sparse[2] = "third";

    expect(
      flattenBindingTree({
        variableName: "sparse",
        value: sparse,
        expandedIds: new Set(["[]"]),
      })
    ).toEqual([
      {
        type: "node",
        id: "[0]",
        level: 0,
        label: "[0]",
        valueSummary: '"first"',
        expressionPath: "sparse[0]",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: "[1]",
        level: 0,
        label: "[1]",
        valueSummary: "",
        expressionPath: "sparse[1]",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: "[2]",
        level: 0,
        label: "[2]",
        valueSummary: '"third"',
        expressionPath: "sparse[2]",
        isExpanded: undefined,
      },
    ]);
  });

  test("populates fullStringValue only for strings truncated past 60 characters", () => {
    const exact60 = "a".repeat(60);
    const over60 = `${"b".repeat(60)}c`;

    expect(
      flattenBindingTree({
        variableName: "data",
        value: { exact60, over60, count: 123 },
        expandedIds: new Set(["[]"]),
      })
    ).toEqual([
      {
        type: "node",
        id: '["exact60"]',
        level: 0,
        label: "exact60",
        valueSummary: JSON.stringify(exact60),
        expressionPath: "data.exact60",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: '["over60"]',
        level: 0,
        label: "over60",
        valueSummary: JSON.stringify(`${"b".repeat(60)}…`),
        fullStringValue: over60,
        expressionPath: "data.over60",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: '["count"]',
        level: 0,
        label: "count",
        valueSummary: "123",
        expressionPath: "data.count",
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

    const rows = flattenBindingTree({
      variableName: "Collection Item",
      value: collectionValue,
      expandedIds: new Set(selection!.ancestorIds),
      visibleRanges: selection!.visibleRanges,
    });

    expect(
      rows.find((row) => row.type === "node" && row.id === selection!.nodeId)
    ).toMatchObject({
      type: "node",
      id: '["items",120,"slug"]',
      expressionPath: `${encodeDataVariableName("Collection Item")}.items[120].slug`,
      valueSummary: '"item-120"',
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

  test("resolves bounded visibleRanges for array and object paths beyond the first page and reveals them in flattenBindingTree", () => {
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

    const listRows = flattenBindingTree({
      variableName: "list",
      value: listValue,
      expandedIds: new Set(listSelection!.ancestorIds),
      visibleRanges: listSelection!.visibleRanges,
    });
    expect(
      listRows.find(
        (row) => row.type === "node" && row.id === listSelection!.nodeId
      )
    ).toMatchObject({
      type: "node",
      id: '[120,"title"]',
      expressionPath: "list[120].title",
      valueSummary: '"Item 120"',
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

    const objectRows = flattenBindingTree({
      variableName: "record",
      value: objectValue,
      expandedIds: new Set(objectSelection!.ancestorIds),
      visibleRanges: objectSelection!.visibleRanges,
    });
    expect(
      objectRows.find(
        (row) => row.type === "node" && row.id === objectSelection!.nodeId
      )
    ).toMatchObject({
      type: "node",
      id: '["items","key125"]',
      expressionPath: "record.items.key125",
      valueSummary: "125",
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

    const rows = flattenBindingTree({
      variableName: "list",
      value: sparse,
      expandedIds: new Set(selection!.ancestorIds),
      visibleRanges: selection!.visibleRanges,
    });
    expect(rows[0]).toEqual({
      type: "show-previous",
      id: "[]:show-previous",
      parentId: "[]",
      level: 0,
    });
    expect(rows).toHaveLength(102);
    expect(
      rows.find((row) => row.type === "node" && row.id === selection!.nodeId)
    ).toMatchObject({
      type: "node",
      id: '[99999,"title"]',
      expressionPath: "list[99999].title",
      valueSummary: '"Deep item"',
    });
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
});
