import * as csstree from "css-tree";
import {
  createKeyframesId,
  cssWideKeywords,
  getKeyframesId,
  hyphenateProperty,
  isGlobalKeyframesValue,
  isKeyframesProperty,
  toKeyframesProperty,
  toValue,
  type CssProperty,
  type KeyframesValue,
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
const SHORTHAND_KEYWORDS = new Set([
  ...EASING_KEYWORDS,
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

const findShorthandNameNodeInSegment = (
  nodes: csstree.CssNode[]
): KeyframeNameNode | undefined => {
  if (nodes.length === 0) {
    return undefined;
  }

  let timeCount = 0;
  let hasAutoDuration = false;
  let hasEasing = false;
  let hasIterationCount = false;
  let hasDirection = false;
  let hasFillMode = false;
  let hasPlayState = false;
  let hasTimeline = false;

  // First pass: claim slots from unambiguous non-keyword tokens so keywords
  // appearing earlier in the same item (e.g. `1s ease cubic-bezier(...)`)
  // are still recognized as `<keyframes-name>`.
  for (const node of nodes) {
    if (node.type === "Operator") {
      return undefined;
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

  let noneCount = 0;
  const candidates: Array<KeyframeNameNode & { isDashedIdent: boolean }> = [];

  for (const node of nodes) {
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
    } else if (
      lower === "auto" &&
      ((timeCount < 2 && !hasAutoDuration) || !hasTimeline)
    ) {
      if (timeCount < 2 && !hasAutoDuration) {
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
    if (second.isDashedIdent) {
      return { node: first.node, name: first.name };
    }
  }
  return undefined;
};

const findAnimationNameNodes = (
  property: AnimationRewritableProperty,
  input: string
): KeyframeNameNode[] => {
  if (input.trim() === "") {
    return [];
  }
  const ast = parseValueAst(input);
  if (ast === undefined) {
    return [];
  }
  const matches: KeyframeNameNode[] = [];
  for (const segment of splitCommaSeparatedSegments(ast)) {
    const match =
      property === "animation-name"
        ? findAnimationNameNodeInSegment(segment)
        : findShorthandNameNodeInSegment(segment);
    if (match !== undefined) {
      matches.push(match);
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
    if (match.node.loc === undefined || match.node.loc === null) {
      continue;
    }
    const nextName = renameMap.get(match.name);
    if (nextName === undefined || nextName === match.name) {
      continue;
    }
    const start = match.node.loc.start.offset;
    const end = match.node.loc.end.offset;
    const rawSlice = input.slice(start, end);
    const trimmedRaw = rawSlice.trimEnd();
    const needsTrailingSpace =
      trimmedRaw.length < rawSlice.length &&
      end < input.length &&
      !/^\s/.test(input.slice(end));
    const mustQuote =
      match.node.type === "String" ||
      (property === "animation" &&
        (SHORTHAND_KEYWORDS.has(nextName.toLowerCase()) ||
          nextName.startsWith("--")));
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

export const renameAnimationNamesInCssStylesheet = (
  cssText: string,
  renameMap: ReadonlyMap<string, string>
): string => {
  if (renameMap.size === 0 || cssText.trim() === "") {
    return cssText;
  }
  try {
    const ast = csstree.parse(cssText, { positions: true });
    const replacements: Array<{ start: number; end: number; value: string }> =
      [];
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
        const rawValue = cssText.slice(start, end);
        const renamed = renameAnimationNamesInCssText(
          targetProperty,
          rawValue,
          renameMap
        );
        if (renamed !== rawValue) {
          replacements.push({ start, end, value: renamed });
        }
      },
    });
    return applyTextReplacements(cssText, replacements);
  } catch {
    return cssText;
  }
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
  if (value.type === "keyword" || value.type === "unparsed") {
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

const isEmptyAnimationNameKeyword = (
  property: CssProperty,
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
  property: CssProperty,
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
    const ast = parseValueAst(value.value);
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
    if (items.length === 1 && isEmptyAnimationNameKeyword(property, items[0])) {
      return [];
    }
    return items;
  }
  return [];
};

const toLocalKeyframesValue = (value: KeyframesValue): KeyframesValue => {
  if (value.name === undefined) {
    return value;
  }
  const { name: _name, ...rest } = value;
  return rest;
};

export const scopeLocalKeyframes = <
  Decl extends { property: CssProperty; value: StyleValue; state?: string },
>(
  styleSourceId: string,
  decls: Decl[],
  allowGlobalNames: boolean,
  existingIdsByKey?: ReadonlyMap<string, string>
): Decl[] => {
  if (allowGlobalNames) {
    const globalIdByName = new Map<string, string>(existingIdsByKey);
    let hasKeyframesDecl = false;
    for (const decl of decls) {
      if (
        isKeyframesProperty(decl.property) === false ||
        decl.value.type !== "keyframes"
      ) {
        continue;
      }
      hasKeyframesDecl = true;
      if (isGlobalKeyframesValue(decl.value)) {
        continue;
      }
      const authoredName = getKeyframesId(decl.property);
      if (globalIdByName.has(authoredName) === false) {
        globalIdByName.set(
          authoredName,
          createKeyframesId(`${styleSourceId}:global:${authoredName}`)
        );
      }
    }
    if (hasKeyframesDecl === false) {
      return decls;
    }
    return decls.map((decl) => {
      if (
        isKeyframesProperty(decl.property) === false ||
        decl.value.type !== "keyframes"
      ) {
        return decl;
      }
      if (isGlobalKeyframesValue(decl.value)) {
        return decl.state === undefined ? decl : { ...decl, state: undefined };
      }
      const authoredName = getKeyframesId(decl.property);
      const id =
        globalIdByName.get(authoredName) ??
        createKeyframesId(`${styleSourceId}:global:${authoredName}`);
      return {
        ...decl,
        state: undefined,
        property: toKeyframesProperty(id),
        value: { ...decl.value, name: authoredName },
      };
    });
  }

  const renameMap = new Map<string, string>(existingIdsByKey);
  let hasKeyframesDecl = false;
  for (const decl of decls) {
    if (
      isKeyframesProperty(decl.property) === false ||
      decl.value.type !== "keyframes"
    ) {
      continue;
    }
    hasKeyframesDecl = true;
    const rawName = getKeyframesId(decl.property);
    if (renameMap.has(rawName)) {
      continue;
    }
    renameMap.set(rawName, createKeyframesId(`${styleSourceId}:${rawName}`));
  }
  if (renameMap.size === 0 && hasKeyframesDecl === false) {
    return decls;
  }
  return decls.map((decl) => {
    if (isKeyframesProperty(decl.property) && decl.value.type === "keyframes") {
      const rawName = getKeyframesId(decl.property);
      const renamed = renameMap.get(rawName);
      const nextValue = toLocalKeyframesValue(decl.value);
      if (renamed !== undefined) {
        return {
          ...decl,
          state: undefined,
          property: toKeyframesProperty(renamed),
          value: nextValue,
        };
      }
      return nextValue === decl.value && decl.state === undefined
        ? decl
        : { ...decl, state: undefined, value: nextValue };
    }
    if (renameMap.size === 0) {
      return decl;
    }
    const nextValue = renameAnimationNamesInStyleValue(
      decl.property,
      decl.value,
      renameMap
    );
    return nextValue === decl.value ? decl : { ...decl, value: nextValue };
  });
};
