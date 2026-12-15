import * as csstree from "css-tree";
import {
  cssWideKeywords,
  hyphenateProperty,
  toValue,
  type CssProperty,
  type LayerValueItem,
  type StyleValue,
} from "@webstudio-is/css-engine";
import { parseCssValue } from "./parse-css-value";

export type AnimationRewritableProperty = "animation" | "animation-name";

const EASING_KEYWORDS = new Set([
  "linear",
  "ease",
  "ease-in",
  "ease-out",
  "ease-in-out",
  "step-start",
  "step-end",
]);

const EASING_FUNCTIONS = new Set(["cubic-bezier", "steps", "linear"]);
const TIMELINE_FUNCTIONS = new Set(["scroll", "view"]);

const DIRECTION_KEYWORDS = new Set([
  "normal",
  "reverse",
  "alternate",
  "alternate-reverse",
]);

const FILL_MODE_KEYWORDS = new Set(["forwards", "backwards", "both"]);
const PLAY_STATE_KEYWORDS = new Set(["running", "paused"]);

export const getAnimationRewritableProperty = (
  property: string
): AnimationRewritableProperty | undefined => {
  const hyphenated: string = hyphenateProperty(property);
  if (hyphenated === "animation" || hyphenated === "animation-name") {
    return hyphenated;
  }
  return undefined;
};

const parseValueAst = (input: string): csstree.Value | undefined => {
  let hasParseError = false;
  try {
    const ast = csstree.parse(input, {
      context: "value",
      positions: true,
      onParseError: () => {
        hasParseError = true;
      },
    });
    if (hasParseError || ast.type !== "Value") {
      return undefined;
    }
    return ast;
  } catch {
    return undefined;
  }
};

const splitCommaSeparatedSegments = (
  valueNode: csstree.Value
): csstree.CssNode[][] => {
  const segments: csstree.CssNode[][] = [[]];
  for (const child of valueNode.children) {
    if (child.type === "Operator" && child.value === ",") {
      segments.push([]);
    } else if (child.type !== "WhiteSpace" && child.type !== "Comment") {
      segments.at(-1)?.push(child);
    }
  }
  return segments;
};

type KeyframeNameNode = {
  node: csstree.Identifier | csstree.StringNode;
  name: string;
};

const findAnimationNameNodeInSegment = (
  nodes: csstree.CssNode[]
): KeyframeNameNode | undefined => {
  if (nodes.length !== 1) {
    return undefined;
  }
  const [node] = nodes;
  if (node.type === "Identifier") {
    const name = csstree.ident.decode(node.name);
    const lower = name.toLowerCase();
    if (lower === "none" || cssWideKeywords.has(lower)) {
      return undefined;
    }
    return { node, name };
  }
  if (node.type === "String") {
    return { node, name: node.value };
  }
  return undefined;
};

const findShorthandNameNodeInSegment = (
  nodes: csstree.CssNode[]
): KeyframeNameNode | undefined => {
  if (nodes.length === 0) {
    return undefined;
  }

  let hasEasing = false;
  let hasIterationCount = false;
  let hasDirection = false;
  let hasFillMode = false;
  let hasPlayState = false;
  let hasTimeline = false;
  let hasName = false;

  // First pass: claim slots from unambiguous non-keyword tokens so keywords
  // appearing earlier in the same item (e.g. `1s ease cubic-bezier(...)`)
  // are still recognized as `<keyframes-name>`.
  for (const node of nodes) {
    if (node.type === "Operator") {
      return undefined;
    }
    if (node.type === "Function") {
      const fnName = node.name.toLowerCase();
      if (EASING_FUNCTIONS.has(fnName)) {
        hasEasing = true;
      } else if (TIMELINE_FUNCTIONS.has(fnName)) {
        hasTimeline = true;
      }
    } else if (node.type === "Number") {
      hasIterationCount = true;
    }
  }

  let noneCount = 0;
  const candidates: Array<
    KeyframeNameNode & { isDashedIdent: boolean; isString: boolean }
  > = [];

  for (const node of nodes) {
    if (node.type === "String") {
      candidates.push({
        node,
        name: node.value,
        isDashedIdent: false,
        isString: true,
      });
      continue;
    }
    if (node.type !== "Identifier") {
      continue;
    }
    const name = csstree.ident.decode(node.name);
    const lower = name.toLowerCase();
    if (cssWideKeywords.has(lower)) {
      return undefined;
    }
    if (lower === "none") {
      noneCount += 1;
    } else if (!hasEasing && EASING_KEYWORDS.has(lower)) {
      hasEasing = true;
    } else if (!hasIterationCount && lower === "infinite") {
      hasIterationCount = true;
    } else if (!hasDirection && DIRECTION_KEYWORDS.has(lower)) {
      hasDirection = true;
    } else if (!hasFillMode && FILL_MODE_KEYWORDS.has(lower)) {
      hasFillMode = true;
    } else if (!hasPlayState && PLAY_STATE_KEYWORDS.has(lower)) {
      hasPlayState = true;
    } else if (!hasTimeline && lower === "auto") {
      hasTimeline = true;
    } else {
      candidates.push({
        node,
        name,
        isDashedIdent: name.startsWith("--"),
        isString: false,
      });
    }
  }

  if (!hasFillMode && noneCount > 0) {
    hasFillMode = true;
    noneCount -= 1;
  }
  if (!hasTimeline && noneCount > 0) {
    hasTimeline = true;
    noneCount -= 1;
  }
  if (!hasName && noneCount > 0) {
    hasName = true;
    noneCount -= 1;
  }
  if (noneCount > 0 || hasName) {
    return undefined;
  }

  if (candidates.length === 1) {
    return { node: candidates[0].node, name: candidates[0].name };
  }
  if (candidates.length === 2 && !hasTimeline) {
    const [first, second] = candidates;
    if (first.isDashedIdent && !second.isDashedIdent) {
      return { node: second.node, name: second.name };
    }
    if (!first.isDashedIdent && second.isDashedIdent) {
      return { node: first.node, name: first.name };
    }
    if (first.isDashedIdent && second.isDashedIdent) {
      return { node: first.node, name: first.name };
    }
  }
  return undefined;
};

export const collectAnimationNamesInCssText = (
  property: AnimationRewritableProperty,
  input: string
): Set<string> => {
  const names = new Set<string>();
  if (input.trim() === "") {
    return names;
  }
  const ast = parseValueAst(input);
  if (ast === undefined) {
    return names;
  }
  for (const segment of splitCommaSeparatedSegments(ast)) {
    const match =
      property === "animation-name"
        ? findAnimationNameNodeInSegment(segment)
        : findShorthandNameNodeInSegment(segment);
    if (match !== undefined) {
      names.add(match.name);
    }
  }
  return names;
};

export const collectAnimationNamesInStyleValue = (
  property: string,
  value: StyleValue
): Set<string> => {
  const names = new Set<string>();
  const targetProperty = getAnimationRewritableProperty(property);
  if (targetProperty === undefined) {
    return names;
  }
  if (value.type === "keyword" || value.type === "unparsed") {
    for (const name of collectAnimationNamesInCssText(
      targetProperty,
      value.value
    )) {
      names.add(name);
    }
    return names;
  }
  if (value.type === "layers") {
    for (const layer of value.value) {
      for (const name of collectAnimationNamesInStyleValue(
        targetProperty,
        layer
      )) {
        names.add(name);
      }
    }
    return names;
  }
  if (value.type === "tuple") {
    for (const name of collectAnimationNamesInCssText(
      targetProperty,
      toValue(value)
    )) {
      names.add(name);
    }
  }
  return names;
};

export const renameAnimationNamesInCssText = (
  property: AnimationRewritableProperty,
  input: string,
  renameMap: ReadonlyMap<string, string>
): string => {
  if (renameMap.size === 0 || input.trim() === "") {
    return input;
  }
  const ast = parseValueAst(input);
  if (ast === undefined) {
    return input;
  }
  const segments = splitCommaSeparatedSegments(ast);
  const replacements: Array<{
    start: number;
    end: number;
    nextName: string;
    isString: boolean;
  }> = [];

  for (const segment of segments) {
    const match =
      property === "animation-name"
        ? findAnimationNameNodeInSegment(segment)
        : findShorthandNameNodeInSegment(segment);
    if (
      match === undefined ||
      match.node.loc === undefined ||
      match.node.loc === null
    ) {
      continue;
    }
    const nextName = renameMap.get(match.name);
    if (nextName === undefined || nextName === match.name) {
      continue;
    }
    replacements.push({
      start: match.node.loc.start.offset,
      end: match.node.loc.end.offset,
      nextName,
      isString: match.node.type === "String",
    });
  }

  if (replacements.length === 0) {
    return input;
  }

  let output = input;
  replacements.sort((left, right) => right.start - left.start);
  for (const { start, end, nextName, isString } of replacements) {
    const rawSlice = input.slice(start, end);
    const trimmedRaw = rawSlice.trimEnd();
    const needsTrailingSpace =
      trimmedRaw.length < rawSlice.length &&
      end < input.length &&
      !/^\s/.test(input.slice(end));
    const encoded = isString
      ? csstree.string.encode(nextName)
      : csstree.ident.encode(nextName);
    const replacement = `${encoded}${needsTrailingSpace ? " " : ""}`;
    output = output.slice(0, start) + replacement + output.slice(end);
  }
  return output;
};

export const renameAnimationNamesInStyleValue = (
  property: string,
  value: StyleValue,
  renameMap: ReadonlyMap<string, string>
): StyleValue => {
  if (renameMap.size === 0) {
    return value;
  }
  const targetProperty = getAnimationRewritableProperty(property);
  if (targetProperty === undefined) {
    return value;
  }
  if (value.type === "keyword") {
    const renamed = renameAnimationNamesInCssText(
      targetProperty,
      value.value,
      renameMap
    );
    if (renamed === value.value) {
      return value;
    }
    return {
      type: "unparsed",
      value: renamed,
      ...(value.hidden === undefined ? {} : { hidden: value.hidden }),
      ...(value.label === undefined ? {} : { label: value.label }),
    };
  }
  if (value.type === "unparsed") {
    const renamed = renameAnimationNamesInCssText(
      targetProperty,
      value.value,
      renameMap
    );
    if (renamed === value.value) {
      return value;
    }
    return {
      ...value,
      value: renamed,
    };
  }
  if (value.type === "layers") {
    let changed = false;
    const renamedLayers = value.value.map((layer) => {
      const next = renameAnimationNamesInStyleValue(
        targetProperty,
        layer,
        renameMap
      );
      if (next !== layer) {
        changed = true;
      }
      return next as LayerValueItem;
    });
    if (changed === false) {
      return value;
    }
    return {
      ...value,
      value: renamedLayers,
    };
  }
  if (value.type === "tuple") {
    const serialized = toValue(value);
    const renamed = renameAnimationNamesInCssText(
      targetProperty,
      serialized,
      renameMap
    );
    if (renamed === serialized) {
      return value;
    }
    return {
      type: "unparsed",
      value: renamed,
      ...(value.hidden === undefined ? {} : { hidden: value.hidden }),
    };
  }
  return value;
};

export const splitAnimationStyleValueLayers = (
  property: CssProperty,
  value: StyleValue
): LayerValueItem[] => {
  if (value.type === "layers") {
    return value.value;
  }
  if (value.type === "keyword") {
    if (
      property === "animation-name" &&
      (value.value === "none" || cssWideKeywords.has(value.value))
    ) {
      return [];
    }
    return [value];
  }
  if (
    value.type === "unit" ||
    value.type === "function" ||
    value.type === "var"
  ) {
    return [value];
  }
  if (value.type === "unparsed") {
    const ast = parseValueAst(value.value);
    if (ast === undefined) {
      return value.value.trim() === "" ? [] : [value];
    }
    const segments = splitCommaSeparatedSegments(ast);
    if (segments.length === 0) {
      return [];
    }
    const items: LayerValueItem[] = [];
    for (const segment of segments) {
      if (segment.length === 0) {
        continue;
      }
      const segmentText = csstree
        .generate({
          type: "Value",
          loc: null,
          children: new csstree.List<csstree.CssNode>().fromArray(segment),
        })
        .trim();
      if (segmentText === "") {
        continue;
      }
      const parsed = parseCssValue(property, segmentText, false);
      const item: LayerValueItem =
        parsed.type === "invalid" || parsed.type === "layers"
          ? { type: "unparsed", value: segmentText }
          : (parsed as LayerValueItem);
      const withHidden =
        value.hidden === true ? { ...item, hidden: true } : item;
      const withLabel =
        segments.length === 1 &&
        value.label !== undefined &&
        (withHidden.type === "unparsed" ||
          withHidden.type === "keyword" ||
          withHidden.type === "var")
          ? { ...withHidden, label: value.label }
          : withHidden;
      items.push(withLabel);
    }
    if (
      property === "animation-name" &&
      items.length === 1 &&
      items[0].type === "keyword" &&
      (items[0].value === "none" || cssWideKeywords.has(items[0].value))
    ) {
      return [];
    }
    return items;
  }
  return [];
};
