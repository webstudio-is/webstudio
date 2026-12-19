import type { Diagnostic } from "@codemirror/lint";
import * as csstree from "css-tree";
import {
  extractKeyframesNameToken,
  extractKeyframeSelectorOffsets,
  getCssSyntaxErrorDetails,
  isValidDeclaration,
  parseCss,
  parseValidatedCssAst,
  parseKeyframesAtrule,
  shorthandProperties,
} from "@webstudio-is/css-data";
import {
  calcKeyframeOffsets,
  formatKeyframeOffset,
  getKeyframesName,
  hyphenateProperty,
  isKeyframesProperty,
  isStatelessKeyframesState,
  isValidKeyframesName,
  toKeyframesProperty,
  toValue,
  type CssProperty,
  type KeyframesProperty,
  type KeyframesValue,
} from "@webstudio-is/css-engine";
import type { StyleDecl } from "@webstudio-is/sdk";

const shorthandSet = new Set<string>(shorthandProperties);

export type KeyframesRuleRange = {
  property: KeyframesProperty;
  name: string;
  from: number;
  to: number;
  headerFrom: number;
  headerTo: number;
  blockFrom: number;
};

export type ParsedKeyframesBlock = {
  keyframes: Map<KeyframesProperty, KeyframesValue>;
  diagnostics: Diagnostic[];
  mentionedProperties: Set<KeyframesProperty>;
  overriddenRanges: Array<{ from: number; to: number }>;
  ruleRanges: KeyframesRuleRange[];
  canDelete: boolean;
};

export type ApplyKeyframesChanges = {
  oldKeyframes: Map<KeyframesProperty, KeyframesValue>;
  initialParsedKeyframes: Map<KeyframesProperty, KeyframesValue>;
  newKeyframes: Map<KeyframesProperty, KeyframesValue>;
  mentionedProperties: ReadonlySet<KeyframesProperty>;
  canDelete: boolean;
};

export const getOwnedEditableKeyframes = (
  styles: ReadonlyMap<string, StyleDecl>,
  {
    styleSourceId,
    breakpointId,
    allowGlobalNames,
  }: {
    styleSourceId: string;
    breakpointId: string;
    allowGlobalNames: boolean;
  }
): Array<{ property: KeyframesProperty; value: KeyframesValue }> => {
  if (!allowGlobalNames) {
    return [];
  }
  const owned: Array<{ property: KeyframesProperty; value: KeyframesValue }> =
    [];
  for (const declaration of styles.values()) {
    if (
      declaration.styleSourceId !== styleSourceId ||
      declaration.breakpointId !== breakpointId ||
      !isStatelessKeyframesState(declaration.state) ||
      !isKeyframesProperty(declaration.property) ||
      declaration.value.type !== "keyframes" ||
      declaration.value.hidden === true
    ) {
      continue;
    }
    if (!isValidKeyframesName(getKeyframesName(declaration.property))) {
      continue;
    }
    owned.push({
      property: declaration.property,
      value: declaration.value,
    });
  }
  return owned;
};

export const formatKeyframesRule = (
  property: KeyframesProperty,
  value: KeyframesValue
) => {
  if (value.hidden === true) {
    return;
  }
  const header = toKeyframesProperty(getKeyframesName(property));
  const offsets = calcKeyframeOffsets(value.value);
  const frames = value.value.map((keyframe, index) => {
    const styles = Object.entries(keyframe.styles)
      .map(
        ([styleProperty, styleValue]) =>
          `    ${hyphenateProperty(styleProperty as CssProperty)}: ${toValue(styleValue)};`
      )
      .join("\n");
    const offsetLabel = formatKeyframeOffset(offsets[index]!);
    return styles === ""
      ? `  ${offsetLabel} {}`
      : `  ${offsetLabel} {\n${styles}\n  }`;
  });
  if (frames.length === 0) {
    return `${header} {}`;
  }
  return `${header} {\n${frames.join("\n")}\n}`;
};

export const formatKeyframesBlock = (
  keyframes: ReadonlyMap<KeyframesProperty, KeyframesValue>
) => {
  const rules: string[] = [];
  for (const [property, value] of keyframes) {
    const rule = formatKeyframesRule(property, value);
    if (rule !== undefined) {
      rules.push(rule);
    }
  }
  return rules.join("\n\n");
};

const createKeyframesRuleRange = (
  node: csstree.Atrule,
  name: string,
  property: KeyframesProperty,
  sourceLength: number
): KeyframesRuleRange => {
  const from = node.loc?.start.offset ?? 0;
  const to = node.loc?.end.offset ?? sourceLength;
  const blockFrom = node.block?.loc?.start.offset ?? to;
  const headerTo = node.prelude?.loc?.end.offset ?? blockFrom;
  return {
    property,
    name,
    from,
    to,
    headerFrom: from,
    headerTo,
    blockFrom,
  };
};

export const extractKeyframesRuleRanges = (
  source: string,
  options: {
    allowGlobalNames?: boolean;
  } = {}
): KeyframesRuleRange[] => {
  if (source.trim() === "") {
    return [];
  }
  const allowGlobalNames = options.allowGlobalNames ?? true;
  if (!allowGlobalNames) {
    return [];
  }
  let ast: csstree.CssNode;
  try {
    ast = csstree.parse(source, { positions: true });
  } catch {
    return [];
  }
  if (ast.type !== "StyleSheet") {
    return [];
  }
  const ruleRanges: KeyframesRuleRange[] = [];
  for (const node of ast.children) {
    if (
      node.type !== "Atrule" ||
      node.name.toLowerCase() !== "keyframes" ||
      node.block === null
    ) {
      continue;
    }
    const name = extractKeyframesNameToken(node);
    if (name === undefined || isValidKeyframesName(name) === false) {
      continue;
    }
    ruleRanges.push(
      createKeyframesRuleRange(
        node,
        name,
        toKeyframesProperty(name),
        source.length
      )
    );
  }
  return ruleRanges;
};

const validateStopBlock = (
  source: string,
  block: csstree.Block,
  cssVars: Map<string, string>,
  diagnostics: Diagnostic[]
): boolean => {
  const blockFrom = block.loc?.start.offset ?? 0;
  const blockTo = block.loc?.end.offset ?? source.length;
  let hasErrors = false;
  const draftCssVars = new Map(cssVars);
  const declarations: Array<{
    node: csstree.Declaration;
    from: number;
    to: number;
  }> = [];

  for (const child of block.children) {
    const childNode = child as csstree.CssNode;
    if (childNode.type === "Raw" && /^[\s;]*$/.test(childNode.value)) {
      continue;
    }
    const childFrom = childNode.loc?.start.offset ?? blockFrom;
    const childTo = childNode.loc?.end.offset ?? blockTo;
    if (childNode.type !== "Declaration") {
      hasErrors = true;
      diagnostics.push({
        from: childFrom,
        to: childTo,
        severity: "error",
        message:
          "Only property: value declarations are supported in keyframe stops.",
      });
      continue;
    }
    if (
      childNode.property.startsWith("--") &&
      childNode.important !== true &&
      typeof childNode.important !== "string"
    ) {
      draftCssVars.set(
        childNode.property,
        csstree.generate(childNode.value).trim()
      );
    }
    declarations.push({ node: childNode, from: childFrom, to: childTo });
  }

  for (const { node, from, to } of declarations) {
    // CSS Animations 1 §3 ignores !important in @keyframes; flag it via the
    // existing declaration diagnostic so authored rules are never silently dropped.
    if (node.important === true || typeof node.important === "string") {
      hasErrors = true;
      diagnostics.push({
        from,
        to,
        severity: "error",
        message: `Invalid value for ${node.property}.`,
      });
      continue;
    }
    const rawText = csstree.generate(node);
    const rawValue = csstree.generate(node.value).trim();
    const lowercaseProperty = node.property.startsWith("--")
      ? node.property
      : node.property.toLowerCase();

    if (
      shorthandSet.has(lowercaseProperty) &&
      rawValue !== "" &&
      !isValidDeclaration(lowercaseProperty as CssProperty, rawValue)
    ) {
      hasErrors = true;
      diagnostics.push({
        from,
        to,
        severity: "error",
        message: `Invalid value for ${node.property}.`,
      });
      continue;
    }

    const parsed = parseCss(`.ws-kf{${rawText}}`, draftCssVars, undefined, {
      preserveShorthandVariables: true,
    });
    const hasInvalidValue = parsed.styles.some(
      (style) =>
        style.value.type === "invalid" ||
        style.value.type === "guaranteedInvalid"
    );
    if (
      parsed.errors.length > 0 ||
      parsed.styles.length === 0 ||
      hasInvalidValue
    ) {
      hasErrors = true;
      if (parsed.errors.length > 0) {
        for (const message of parsed.errors) {
          diagnostics.push({ from, to, severity: "error", message });
        }
      } else {
        diagnostics.push({
          from,
          to,
          severity: "error",
          message: `Invalid value for ${node.property}.`,
        });
      }
    }
  }

  return !hasErrors;
};

const pushPointDiagnostic = (
  diagnostics: Diagnostic[],
  sourceLength: number,
  rawOffset: number | undefined,
  message: string
) => {
  const offset = Math.max(0, Math.min(rawOffset ?? sourceLength, sourceLength));
  diagnostics.push({
    from: offset,
    to: Math.min(sourceLength, offset + 1),
    severity: "error",
    message,
  });
};

export const parseKeyframesBlock = (
  source: string,
  options: {
    cssVars?: Map<string, string>;
    allowGlobalNames?: boolean;
  } = {}
): ParsedKeyframesBlock => {
  const cssVars = options.cssVars ?? new Map<string, string>();
  const allowGlobalNames = options.allowGlobalNames ?? true;
  const keyframes = new Map<KeyframesProperty, KeyframesValue>();
  const diagnostics: Diagnostic[] = [];
  const mentionedProperties = new Set<KeyframesProperty>();
  const previousValidRanges = new Map<
    KeyframesProperty,
    { from: number; to: number }
  >();
  const overriddenRanges: Array<{ from: number; to: number }> = [];
  const ruleRanges: KeyframesRuleRange[] = [];
  let canDelete = true;

  if (source.trim() === "") {
    return {
      keyframes,
      diagnostics,
      mentionedProperties,
      overriddenRanges,
      ruleRanges,
      canDelete,
    };
  }

  const wholeSyntaxError = getCssSyntaxErrorDetails(source);
  if (wholeSyntaxError !== undefined) {
    canDelete = false;
  }

  let ast: csstree.CssNode;
  let parseErrorCount = 0;
  try {
    const validated = parseValidatedCssAst(source);
    if (validated.ast !== undefined) {
      ast = validated.ast;
    } else {
      ast = csstree.parse(source, {
        positions: true,
        onParseError: (error) => {
          canDelete = false;
          parseErrorCount += 1;
          pushPointDiagnostic(
            diagnostics,
            source.length,
            error.offset,
            error.message
          );
        },
      });
    }
  } catch (error) {
    return {
      keyframes,
      diagnostics: [
        {
          from: 0,
          to: source.length,
          severity: "error",
          message: String(error),
        },
      ],
      mentionedProperties,
      overriddenRanges,
      ruleRanges,
      canDelete: false,
    };
  }

  if (wholeSyntaxError !== undefined && parseErrorCount === 0) {
    pushPointDiagnostic(
      diagnostics,
      source.length,
      wholeSyntaxError.offset,
      wholeSyntaxError.message
    );
  }

  if (ast.type !== "StyleSheet") {
    return {
      keyframes,
      diagnostics,
      mentionedProperties,
      overriddenRanges,
      ruleRanges,
      canDelete: false,
    };
  }

  for (const node of ast.children) {
    const from = node.loc?.start.offset ?? 0;
    const to = node.loc?.end.offset ?? source.length;

    if (node.type !== "Atrule" || node.name.toLowerCase() !== "keyframes") {
      canDelete = false;
      diagnostics.push({
        from,
        to,
        severity: "error",
        message: "Only @keyframes rules are supported in this block.",
      });
      continue;
    }

    const rawName = extractKeyframesNameToken(node);
    const property =
      rawName !== undefined && isValidKeyframesName(rawName)
        ? toKeyframesProperty(rawName)
        : undefined;
    if (property !== undefined) {
      mentionedProperties.add(property);
    }

    const headerTo =
      node.prelude?.loc?.end.offset ?? node.block?.loc?.start.offset ?? to;

    if (node.block === null) {
      canDelete = false;
      diagnostics.push({
        from,
        to,
        severity: "error",
        message: "Expected @keyframes block.",
      });
      continue;
    }

    if (rawName === undefined || property === undefined) {
      canDelete = false;
      diagnostics.push({
        from,
        to: headerTo,
        severity: "error",
        message: "Invalid @keyframes name.",
      });
      continue;
    }

    if (!allowGlobalNames) {
      canDelete = false;
      diagnostics.push({
        from,
        to: headerTo,
        severity: "error",
        message: "Global @keyframes can only be defined on Global Root.",
      });
      continue;
    }

    ruleRanges.push(
      createKeyframesRuleRange(node, rawName, property, source.length)
    );

    if (wholeSyntaxError !== undefined) {
      const ruleSlice = source.slice(from, to);
      const ruleSyntaxError = getCssSyntaxErrorDetails(ruleSlice);
      if (ruleSyntaxError !== undefined) {
        canDelete = false;
        const hasRuleDiagnostic = diagnostics.some(
          (diagnostic) => diagnostic.from >= from && diagnostic.from <= to
        );
        if (hasRuleDiagnostic === false) {
          pushPointDiagnostic(
            diagnostics,
            source.length,
            from + (ruleSyntaxError.offset ?? ruleSlice.length),
            ruleSyntaxError.message
          );
        }
        continue;
      }
    }

    let ruleValid = true;
    for (const child of node.block.children) {
      const childFrom = child.loc?.start.offset ?? from;
      const childTo = child.loc?.end.offset ?? to;
      if (child.type !== "Rule" || child.block === null) {
        canDelete = false;
        ruleValid = false;
        diagnostics.push({
          from: childFrom,
          to: childTo,
          severity: "error",
          message: "Only keyframe stop rules are supported inside @keyframes.",
        });
        continue;
      }
      if (extractKeyframeSelectorOffsets(child.prelude) === undefined) {
        canDelete = false;
        ruleValid = false;
        diagnostics.push({
          from: child.prelude?.loc?.start.offset ?? childFrom,
          to: child.prelude?.loc?.end.offset ?? childTo,
          severity: "error",
          message: "Invalid keyframe stop selector. Use from, to, or 0%-100%.",
        });
        continue;
      }
      if (!validateStopBlock(source, child.block, cssVars, diagnostics)) {
        canDelete = false;
        ruleValid = false;
      }
    }

    if (!ruleValid) {
      continue;
    }

    const parsed = parseKeyframesAtrule(node, cssVars);
    if (parsed === undefined) {
      canDelete = false;
      diagnostics.push({
        from,
        to,
        severity: "error",
        message: "Invalid @keyframes rule.",
      });
      continue;
    }

    const previousRange = previousValidRanges.get(property);
    if (previousRange !== undefined) {
      overriddenRanges.push(previousRange);
    }
    previousValidRanges.set(property, { from, to });
    keyframes.set(property, parsed.value);
  }

  return {
    keyframes,
    diagnostics,
    mentionedProperties,
    overriddenRanges,
    ruleRanges,
    canDelete,
  };
};
