import { describe, expect, test } from "vitest";
import { encodeDataVariableName } from "@webstudio-is/project-build/runtime";
import { flattenBindingTree, formatExpressionPath } from "./binding-data-tree";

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
  test("returns empty list when value is undefined", () => {
    expect(
      flattenBindingTree({
        variableName: "collection",
        value: undefined,
        expandedIds: new Set(["[]"]),
      })
    ).toEqual([]);
  });

  test("flattens root, object, and array paths for expanded nodes", () => {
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
        id: "[]",
        level: 0,
        label: "collection",
        valueSummary: "Object",
        expressionPath: "collection",
        isExpanded: true,
      },
      {
        type: "node",
        id: '["items"]',
        level: 1,
        label: "items",
        valueSummary: "Array (2)",
        expressionPath: "collection.items",
        isExpanded: true,
      },
      {
        type: "node",
        id: '["items",0]',
        level: 2,
        label: "[0]",
        valueSummary: "Object",
        expressionPath: "collection.items[0]",
        isExpanded: true,
      },
      {
        type: "node",
        id: '["items",0,"name"]',
        level: 3,
        label: "name",
        valueSummary: '"First"',
        expressionPath: "collection.items[0].name",
        isExpanded: undefined,
      },
      {
        type: "node",
        id: '["items",1]',
        level: 2,
        label: "[1]",
        valueSummary: "Object",
        expressionPath: "collection.items[1]",
        isExpanded: false,
      },
      {
        type: "node",
        id: '["meta"]',
        level: 1,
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

    // 1 root + 100 visible items
    expect(nodeRows).toHaveLength(101);
    expect(showMoreRow).toEqual({
      type: "show-more",
      id: "[]:show-more",
      parentId: "[]",
      level: 1,
    });

    const expandedRows = flattenBindingTree({
      variableName: "list",
      value: largeArray,
      expandedIds: new Set(["[]"]),
      visibleLimits: new Map([["[]", 200]]),
    });
    expect(expandedRows).toHaveLength(151);
    expect(expandedRows.some((row) => row.type === "show-more")).toBe(false);

    const largeObject = Object.fromEntries(
      Array.from({ length: 150 }, (_, index) => [`item${index}`, index])
    );
    const objectRows = flattenBindingTree({
      variableName: "items",
      value: largeObject,
      expandedIds: new Set(["[]"]),
    });
    expect(objectRows.filter((row) => row.type === "node")).toHaveLength(101);
    expect(objectRows.at(-1)).toMatchObject({ type: "show-more" });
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
    expect(maxLevel).toBe(50);
  });
});
