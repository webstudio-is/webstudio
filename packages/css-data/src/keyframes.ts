import * as csstree from "css-tree";
import {
  cssWideKeywords,
  hyphenateProperty,
  isKeyframesProperty,
  isLayerValueItem,
  toValue,
  type KeywordValue,
  type LayerValueItem,
  type StyleValue,
  type UnparsedValue,
} from "@webstudio-is/css-engine";
import { parseCssValue, parseCssValueAst } from "./parse-css-value";
import { splitCommaSeparatedMeaningfulNodes } from "./css-node-utils";
import { easingKeywords } from "./easing-validation";

export type AnimationRewritableProperty = "animation" | "animation-name";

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
const SHORTHAND_KEYWORDS = new Set([
  ...easingKeywords,
  ...DIRECTION_KEYWORDS,
  ...FILL_MODE_KEYWORDS,
  ...PLAY_STATE_KEYWORDS,
  "infinite",
  "auto",
  "none",
]);

export const applyTextReplacements = (
  source: string,
  replacements: ReadonlyArray<{ start: number; end: number; value: string }>
): string => {
  if (replacements.length === 0) {
    return source;
  }
  const sorted = [...replacements].sort(
    (left, right) => right.start - left.start
  );
  let output = source;
  for (const { start, end, value } of sorted) {
    output = output.slice(0, start) + value + output.slice(end);
  }
  return output;
};

export const getAnimationRewritableProperty = (
  property: string
): AnimationRewritableProperty | undefined => {
  if (isKeyframesProperty(property)) {
    return undefined;
  }
  const hyphenated: string = hyphenateProperty(property);
  if (hyphenated === "animation" || hyphenated === "animation-name") {
    return hyphenated;
  }
  return undefined;
};

const splitCommaSeparatedSegments = (
  valueNode: csstree.Value
): csstree.CssNode[][] =>
  splitCommaSeparatedMeaningfulNodes(valueNode.children);

const MAX_VAR_FALLBACK_DEPTH = 16;

type KeyframeNameNode = {
  node: csstree.Identifier | csstree.StringNode;
  name: string;
};

type KeyframeNameMatch = KeyframeNameNode & {
  start: number;
  end: number;
};

type ShorthandSlotState = {
  timeCount: number;
  hasAutoDuration: boolean;
  hasEasing: boolean;
  hasIterationCount: boolean;
  hasDirection: boolean;
  hasFillMode: boolean;
  hasPlayState: boolean;
  hasTimeline: boolean;
};

type ShorthandSegmentResult =
  | { kind: "match"; match: KeyframeNameNode }
  | { kind: "none" }
  | { kind: "unresolved"; slots: ShorthandSlotState };

const toKeyframeNameMatch = (
  match: KeyframeNameNode,
  baseOffset: number
): KeyframeNameMatch | undefined => {
  if (match.node.loc === undefined || match.node.loc === null) {
    return undefined;
  }
  return {
    node: match.node,
    name: match.name,
    start: baseOffset + match.node.loc.start.offset,
    end: baseOffset + match.node.loc.end.offset,
  };
};

const extractVarFallback = (
  node: csstree.CssNode,
  input: string
): { text: string; start: number } | undefined => {
  if (node.type !== "Function" || node.name.toLowerCase() !== "var") {
    return undefined;
  }
  const children = node.children
    .toArray()
    .filter((child) => child.type !== "WhiteSpace" && child.type !== "Comment");
  const [nameNode, commaNode, ...fallbackNodes] = children;
  if (
    nameNode?.type !== "Identifier" ||
    nameNode.name.startsWith("--") === false ||
    nameNode.name.length <= 2
  ) {
    return undefined;
  }
  if (
    commaNode === undefined ||
    commaNode.type !== "Operator" ||
    commaNode.value !== "," ||
    fallbackNodes.length === 0
  ) {
    return undefined;
  }
  const firstFallback = fallbackNodes[0];
  const lastFallback = fallbackNodes.at(-1);
  if (
    firstFallback?.loc === null ||
    firstFallback?.loc === undefined ||
    lastFallback?.loc === null ||
    lastFallback?.loc === undefined
  ) {
    return undefined;
  }
  const start = firstFallback.loc.start.offset;
  const end = lastFallback.loc.end.offset;
  const text = input.slice(start, end);
  if (text.trim() === "") {
    return undefined;
  }
  return { text, start };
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
    if (lower === "none" || lower === "default" || cssWideKeywords.has(lower)) {
      return undefined;
    }
    return { node, name };
  }
  if (node.type === "String") {
    return { node, name: node.value };
  }
  return undefined;
};

export const parseAnimationNameValue = (input: string): string | undefined => {
  if (input.trim() === "") {
    return undefined;
  }
  const ast = parseCssValueAst(input);
  if (ast === undefined) {
    return undefined;
  }
  const segments = splitCommaSeparatedSegments(ast);
  if (segments.length !== 1) {
    return undefined;
  }
  return findAnimationNameNodeInSegment(segments[0])?.name;
};

export const getAnimationLayerKeyframeName = (
  item: LayerValueItem | undefined
): string | undefined => {
  if (
    item === undefined ||
    (item.type !== "keyword" && item.type !== "unparsed")
  ) {
    return undefined;
  }
  return parseAnimationNameValue(item.value);
};

const findShorthandNameNodeInSegment = (
  nodes: csstree.CssNode[],
  initialSlots?: ShorthandSlotState
): ShorthandSegmentResult => {
  if (nodes.length === 0) {
    return { kind: "none" };
  }

  let timeCount = initialSlots?.timeCount ?? 0;
  let hasAutoDuration = initialSlots?.hasAutoDuration ?? false;
  let hasEasing = initialSlots?.hasEasing ?? false;
  let hasIterationCount = initialSlots?.hasIterationCount ?? false;
  let hasDirection = initialSlots?.hasDirection ?? false;
  let hasFillMode = initialSlots?.hasFillMode ?? false;
  let hasPlayState = initialSlots?.hasPlayState ?? false;
  let hasTimeline = initialSlots?.hasTimeline ?? false;

  // First pass: claim slots from unambiguous non-keyword tokens so keywords
  // appearing earlier in the same item (e.g. `1s ease cubic-bezier(...)`)
  // are still recognized as `<keyframes-name>`.
  for (const node of nodes) {
    if (node.type === "Operator") {
      return { kind: "none" };
    }
    if (node.type === "Dimension") {
      const unit = node.unit.toLowerCase();
      if (unit === "s" || unit === "ms") {
        timeCount += 1;
      }
    } else if (node.type === "Function") {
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

  let seenTimeCount = 0;
  let noneCount = 0;
  const candidates: Array<KeyframeNameNode & { isDashedIdent: boolean }> = [];

  for (const node of nodes) {
    if (node.type === "Dimension") {
      const unit = node.unit.toLowerCase();
      if (unit === "s" || unit === "ms") {
        seenTimeCount += 1;
      }
      continue;
    }
    if (node.type === "String") {
      candidates.push({
        node,
        name: node.value,
        isDashedIdent: false,
      });
      continue;
    }
    if (node.type !== "Identifier") {
      continue;
    }
    const name = csstree.ident.decode(node.name);
    const lower = name.toLowerCase();
    if (lower === "default" || cssWideKeywords.has(lower)) {
      return { kind: "none" };
    }
    if (lower === "none") {
      noneCount += 1;
    } else if (!hasEasing && easingKeywords.has(lower)) {
      hasEasing = true;
    } else if (!hasIterationCount && lower === "infinite") {
      hasIterationCount = true;
    } else if (!hasDirection && DIRECTION_KEYWORDS.has(lower)) {
      hasDirection = true;
    } else if (!hasFillMode && FILL_MODE_KEYWORDS.has(lower)) {
      hasFillMode = true;
    } else if (!hasPlayState && PLAY_STATE_KEYWORDS.has(lower)) {
      hasPlayState = true;
    } else if (
      lower === "auto" &&
      ((seenTimeCount === 0 && timeCount < 2 && !hasAutoDuration) ||
        !hasTimeline)
    ) {
      if (seenTimeCount === 0 && timeCount < 2 && !hasAutoDuration) {
        hasAutoDuration = true;
      } else {
        hasTimeline = true;
      }
    } else {
      candidates.push({
        node,
        name,
        isDashedIdent: name.startsWith("--"),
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
  if (noneCount > 0) {
    return { kind: "none" };
  }

  if (candidates.length === 1) {
    return {
      kind: "match",
      match: { node: candidates[0].node, name: candidates[0].name },
    };
  }
  if (candidates.length === 2 && !hasTimeline) {
    const [first, second] = candidates;
    if (first.isDashedIdent && !second.isDashedIdent) {
      return {
        kind: "match",
        match: { node: second.node, name: second.name },
      };
    }
    if (second.isDashedIdent) {
      return {
        kind: "match",
        match: { node: first.node, name: first.name },
      };
    }
  }
  return candidates.length === 0
    ? {
        kind: "unresolved",
        slots: {
          timeCount,
          hasAutoDuration,
          hasEasing,
          hasIterationCount,
          hasDirection,
          hasFillMode,
          hasPlayState,
          hasTimeline,
        },
      }
    : { kind: "none" };
};

const findAnimationNameNodes = (
  property: AnimationRewritableProperty,
  input: string,
  baseOffset = 0,
  depth = 0,
  shorthandSlots?: ShorthandSlotState
): KeyframeNameMatch[] => {
  if (input.trim() === "") {
    return [];
  }
  const ast = parseCssValueAst(input, { positions: true });
  if (ast === undefined) {
    return [];
  }
  const matches: KeyframeNameMatch[] = [];
  for (const segment of splitCommaSeparatedSegments(ast)) {
    if (property === "animation-name") {
      const direct = findAnimationNameNodeInSegment(segment);
      if (direct !== undefined) {
        const match = toKeyframeNameMatch(direct, baseOffset);
        if (match !== undefined) {
          matches.push(match);
        }
        continue;
      }
      if (segment.length === 1 && depth < MAX_VAR_FALLBACK_DEPTH) {
        const fallback = extractVarFallback(segment[0], input);
        if (fallback !== undefined) {
          matches.push(
            ...findAnimationNameNodes(
              "animation-name",
              fallback.text,
              baseOffset + fallback.start,
              depth + 1
            )
          );
        }
      }
      continue;
    }

    const shorthandResult = findShorthandNameNodeInSegment(
      segment,
      shorthandSlots
    );
    if (shorthandResult.kind === "match") {
      const match = toKeyframeNameMatch(shorthandResult.match, baseOffset);
      if (match !== undefined) {
        matches.push(match);
      }
      continue;
    }
    if (
      shorthandResult.kind === "unresolved" &&
      depth < MAX_VAR_FALLBACK_DEPTH
    ) {
      for (const node of segment) {
        const fallback = extractVarFallback(node, input);
        if (fallback !== undefined) {
          matches.push(
            ...findAnimationNameNodes(
              "animation",
              fallback.text,
              baseOffset + fallback.start,
              depth + 1,
              shorthandResult.slots
            )
          );
        }
      }
    }
  }
  return matches;
};

export const collectAnimationNamesInCssText = (
  property: AnimationRewritableProperty,
  input: string
): Set<string> => {
  const names = new Set<string>();
  for (const match of findAnimationNameNodes(property, input)) {
    names.add(match.name);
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
  if (value.type === "var") {
    if (value.fallback !== undefined) {
      for (const name of collectAnimationNamesInStyleValue(
        targetProperty,
        value.fallback
      )) {
        names.add(name);
      }
    }
    return names;
  }
  if (value.type === "tuple") {
    for (const name of collectAnimationNamesInCssText(
      targetProperty,
      toValue({ ...value, hidden: false })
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
  const textReplacements: Array<{ start: number; end: number; value: string }> =
    [];

  for (const match of findAnimationNameNodes(property, input)) {
    const nextName = renameMap.get(match.name);
    if (nextName === undefined || nextName === match.name) {
      continue;
    }
    const start = match.start;
    const end = match.end;
    const rawSlice = input.slice(start, end);
    const trimmedRaw = rawSlice.trimEnd();
    const needsTrailingSpace =
      trimmedRaw.length < rawSlice.length &&
      end < input.length &&
      !/^\s/.test(input.slice(end));
    const lowerNextName = nextName.toLowerCase();
    const mustQuote =
      match.node.type === "String" ||
      lowerNextName === "none" ||
      lowerNextName === "default" ||
      cssWideKeywords.has(lowerNextName) ||
      (property === "animation" &&
        (SHORTHAND_KEYWORDS.has(lowerNextName) || nextName.startsWith("--")));
    const encoded = mustQuote
      ? csstree.string.encode(nextName)
      : csstree.ident.encode(nextName);
    textReplacements.push({
      start,
      end,
      value: `${encoded}${needsTrailingSpace ? " " : ""}`,
    });
  }

  return applyTextReplacements(input, textReplacements);
};

const walkSkip = (csstree.walk as unknown as { skip: symbol }).skip;

const walkAnimationDeclarationsInCssStylesheet = (
  cssText: string,
  visit: (
    targetProperty: AnimationRewritableProperty,
    rawValue: string,
    start: number,
    end: number
  ) => void
) => {
  if (cssText.trim() === "") {
    return;
  }
  try {
    const ast = csstree.parse(cssText, { positions: true });
    csstree.walk(ast, {
      enter(node) {
        if (node.type === "Atrule" && node.name.toLowerCase() === "keyframes") {
          return walkSkip;
        }
        if (
          node.type !== "Declaration" ||
          node.value.loc === null ||
          node.value.loc === undefined
        ) {
          return;
        }
        const targetProperty = getAnimationRewritableProperty(
          node.property.toLowerCase()
        );
        if (targetProperty === undefined) {
          return;
        }
        const start = node.value.loc.start.offset;
        const end = node.value.loc.end.offset;
        visit(targetProperty, cssText.slice(start, end), start, end);
      },
    });
  } catch {
    // Ignore malformed CSS stylesheets
  }
};

export const collectAnimationNamesInCssStylesheet = (
  cssText: string
): Set<string> => {
  const names = new Set<string>();
  walkAnimationDeclarationsInCssStylesheet(
    cssText,
    (targetProperty, rawValue) => {
      for (const name of collectAnimationNamesInCssText(
        targetProperty,
        rawValue
      )) {
        names.add(name);
      }
    }
  );
  return names;
};

export const renameAnimationNamesInCssStylesheet = (
  cssText: string,
  renameMap: ReadonlyMap<string, string>
): string => {
  if (renameMap.size === 0 || cssText.trim() === "") {
    return cssText;
  }
  const replacements: Array<{ start: number; end: number; value: string }> = [];
  walkAnimationDeclarationsInCssStylesheet(
    cssText,
    (targetProperty, rawValue, start, end) => {
      const renamed = renameAnimationNamesInCssText(
        targetProperty,
        rawValue,
        renameMap
      );
      if (renamed !== rawValue) {
        replacements.push({ start, end, value: renamed });
      }
    }
  );
  return applyTextReplacements(cssText, replacements);
};

const renameAnimationNamesInTextValue = (
  targetProperty: AnimationRewritableProperty,
  value: KeywordValue | UnparsedValue,
  renameMap: ReadonlyMap<string, string>
): KeywordValue | UnparsedValue => {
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
    type: "unparsed",
    value: renamed,
  };
};

const renameAnimationNamesInLayerItem = (
  targetProperty: AnimationRewritableProperty,
  value: LayerValueItem,
  renameMap: ReadonlyMap<string, string>
): LayerValueItem => {
  if (value.type === "keyword" || value.type === "unparsed") {
    return renameAnimationNamesInTextValue(targetProperty, value, renameMap);
  }
  if (value.type === "var") {
    if (
      value.fallback === undefined ||
      (value.fallback.type !== "keyword" && value.fallback.type !== "unparsed")
    ) {
      return value;
    }
    const nextFallback = renameAnimationNamesInTextValue(
      targetProperty,
      value.fallback,
      renameMap
    );
    if (nextFallback === value.fallback) {
      return value;
    }
    return {
      ...value,
      fallback: nextFallback,
    };
  }
  if (value.type === "tuple") {
    const serialized = toValue({ ...value, hidden: false });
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
  if (value.type === "layers") {
    let changed = false;
    const renamedLayers = value.value.map((layer) => {
      const next = renameAnimationNamesInLayerItem(
        targetProperty,
        layer,
        renameMap
      );
      if (next !== layer) {
        changed = true;
      }
      return next;
    });
    if (changed === false) {
      return value;
    }
    return {
      ...value,
      value: renamedLayers,
    };
  }
  if (isLayerValueItem(value)) {
    return renameAnimationNamesInLayerItem(targetProperty, value, renameMap);
  }
  return value;
};

const isEmptyAnimationNameKeyword = (
  property: string,
  value: Pick<StyleValue, "type"> & { value?: unknown }
): boolean => {
  if (
    property !== "animation-name" ||
    value.type !== "keyword" ||
    typeof value.value !== "string"
  ) {
    return false;
  }
  const lower = value.value.toLowerCase();
  return lower === "none" || cssWideKeywords.has(lower);
};

export const splitAnimationStyleValueLayers = (
  property: string,
  value: StyleValue
): LayerValueItem[] => {
  if (value.type === "layers") {
    return value.value;
  }
  if (value.type === "keyword") {
    return isEmptyAnimationNameKeyword(property, value) ? [] : [value];
  }
  if (
    value.type === "unit" ||
    value.type === "function" ||
    value.type === "tuple" ||
    value.type === "var"
  ) {
    return [value];
  }
  if (value.type === "unparsed") {
    const ast = parseCssValueAst(value.value, { positions: true });
    if (ast === undefined) {
      return value.value.trim() === "" ? [] : [value];
    }
    const segments = splitCommaSeparatedSegments(ast);
    const items: LayerValueItem[] = [];
    for (const segment of segments) {
      if (segment.length === 0) {
        continue;
      }
      const firstLoc = segment[0]?.loc;
      const lastLoc = segment.at(-1)?.loc;
      const segmentText =
        firstLoc && lastLoc
          ? value.value.slice(firstLoc.start.offset, lastLoc.end.offset).trim()
          : csstree
              .generate({
                type: "Value",
                loc: null,
                children: new csstree.List<csstree.CssNode>().fromArray(
                  segment
                ),
              })
              .trim();
      if (segmentText === "") {
        continue;
      }
      const parsed = parseCssValue(property, segmentText, false);
      const item: LayerValueItem =
        parsed.type === "invalid" || isLayerValueItem(parsed) === false
          ? { type: "unparsed", value: segmentText }
          : parsed;
      const withHidden =
        value.hidden === true ? { ...item, hidden: true } : item;
      items.push(withHidden);
    }
    if (items.length === 1 && isEmptyAnimationNameKeyword(property, items[0])) {
      return [];
    }
    return items;
  }
  return [];
};
