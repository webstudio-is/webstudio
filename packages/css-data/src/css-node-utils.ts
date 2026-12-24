import * as csstree from "css-tree";
import type { CssNode } from "css-tree";

// css-tree exposes `skip` as a Symbol on the walk function itself.
// Returning it from an enter() callback prevents descent into child nodes.
export const walkSkip: symbol = (csstree.walk as unknown as { skip: symbol })
  .skip;

export const getMeaningfulNodes = (nodes: Iterable<CssNode>): CssNode[] => {
  const meaningful: CssNode[] = [];
  for (const child of nodes) {
    if (child.type !== "WhiteSpace" && child.type !== "Comment") {
      meaningful.push(child);
    }
  }
  return meaningful;
};

export const splitCommaSeparatedMeaningfulNodes = (
  nodes: Iterable<CssNode>
): CssNode[][] => {
  const segments: CssNode[][] = [[]];
  for (const child of nodes) {
    if (child.type === "Operator" && child.value === ",") {
      segments.push([]);
    } else if (child.type !== "WhiteSpace" && child.type !== "Comment") {
      segments.at(-1)?.push(child);
    }
  }
  return segments;
};
