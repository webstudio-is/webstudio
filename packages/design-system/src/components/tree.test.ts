import { describe, expect, test } from "vitest";
import { getTreeDropTarget, updateTreeExpandedIds } from "./tree";

type Instruction = Parameters<typeof getTreeDropTarget>[0];

describe("getTreeDropTarget", () => {
  test("maps make-child instructions to child drop targets", () => {
    expect(
      getTreeDropTarget({
        type: "make-child",
        currentLevel: 2,
        indentPerLevel: 16,
      } as Instruction)
    ).toEqual({
      parentLevel: 2,
      afterLevel: 3,
    });
  });

  test("maps reorder-below instructions to sibling drop targets", () => {
    expect(
      getTreeDropTarget({
        type: "reorder-below",
        currentLevel: 2,
        indentPerLevel: 16,
      })
    ).toEqual({
      parentLevel: 1,
      afterLevel: 2,
    });
  });

  test("maps reorder-above instructions to sibling drop targets", () => {
    expect(
      getTreeDropTarget({
        type: "reorder-above",
        currentLevel: 2,
        indentPerLevel: 16,
      })
    ).toEqual({
      parentLevel: 1,
      beforeLevel: 2,
    });
  });

  test("maps reparent instructions to requested parent levels", () => {
    expect(
      getTreeDropTarget({
        type: "reparent",
        currentLevel: 4,
        desiredLevel: 2,
        indentPerLevel: 16,
      })
    ).toEqual({
      parentLevel: 1,
      afterLevel: 2,
    });
  });

  test("ignores missing instructions", () => {
    expect(getTreeDropTarget(null)).toBeUndefined();
  });
});

describe("updateTreeExpandedIds", () => {
  type TestNode = { id: string; children?: TestNode[] };
  const tree: TestNode = {
    id: "root",
    children: [
      {
        id: "a",
        children: [{ id: "a1", children: [{ id: "a1x" }] }, { id: "a2" }],
      },
      {
        id: "b",
        children: [{ id: "b1" }],
      },
    ],
  };

  test("toggles single node when all is false", () => {
    const expanded = updateTreeExpandedIds({
      expandedIds: new Set(["other"]),
      node: tree,
      getId: (n) => n.id,
      getChildren: (n) => n.children ?? [],
      expanded: true,
      all: false,
    });
    expect(expanded).toEqual(new Set(["other", "root"]));

    const collapsed = updateTreeExpandedIds({
      expandedIds: expanded,
      node: tree,
      getId: (n) => n.id,
      getChildren: (n) => n.children ?? [],
      expanded: false,
      all: false,
    });
    expect(collapsed).toEqual(new Set(["other"]));
  });

  test("expands and collapses all descendants in BFS order with maxNodes bound", () => {
    const expandedAll = updateTreeExpandedIds({
      expandedIds: new Set(["other"]),
      node: tree,
      getId: (n) => n.id,
      getChildren: (n) => n.children ?? [],
      expanded: true,
      all: true,
    });
    expect(expandedAll).toEqual(
      new Set(["other", "root", "a", "b", "a1", "a2", "b1", "a1x"])
    );

    // Fair BFS: with maxNodes = 4, expands root, a, b, a1 (not exhausting a -> a1 -> a1x before b).
    const bounded = updateTreeExpandedIds({
      expandedIds: new Set(),
      node: tree,
      getId: (n) => n.id,
      getChildren: (n) => n.children ?? [],
      expanded: true,
      all: true,
      maxNodes: 4,
    });
    expect(bounded).toEqual(new Set(["root", "a", "b", "a1"]));

    const collapsedAll = updateTreeExpandedIds({
      expandedIds: expandedAll,
      node: tree,
      getId: (n) => n.id,
      getChildren: (n) => n.children ?? [],
      expanded: false,
      all: true,
    });
    expect(collapsedAll).toEqual(new Set(["other"]));
  });

  test("supports isDescendantId when collapsing nodes outside current children without traversing children", () => {
    let getChildrenCalled = false;
    const collapsed = updateTreeExpandedIds({
      expandedIds: new Set(["root", "root/hidden", "other"]),
      node: { id: "root" } as TestNode,
      getId: (n) => n.id,
      getChildren: () => {
        getChildrenCalled = true;
        return [];
      },
      isDescendantId: (candidate, rootId) => candidate.startsWith(`${rootId}/`),
      expanded: false,
      all: true,
    });
    expect(getChildrenCalled).toBe(false);
    expect(collapsed).toEqual(new Set(["other"]));
  });

  test("terminates safely on cyclic graphs even with a very high maxNodes bound", () => {
    const nodeA: TestNode = { id: "a", children: [] };
    const nodeB: TestNode = { id: "b", children: [nodeA] };
    nodeA.children = [nodeB];

    const expanded = updateTreeExpandedIds({
      expandedIds: new Set(["other"]),
      node: nodeA,
      getId: (n) => n.id,
      getChildren: (n) => n.children ?? [],
      expanded: true,
      all: true,
      maxNodes: Number.MAX_SAFE_INTEGER,
    });
    expect(expanded).toEqual(new Set(["other", "a", "b"]));

    const collapsed = updateTreeExpandedIds({
      expandedIds: expanded,
      node: nodeA,
      getId: (n) => n.id,
      getChildren: (n) => n.children ?? [],
      expanded: false,
      all: true,
      maxNodes: Number.MAX_SAFE_INTEGER,
    });
    expect(collapsed).toEqual(new Set(["other"]));
  });
});
