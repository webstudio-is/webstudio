import type { CssNode } from "css-tree";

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
