import type { Diagnostic } from "@codemirror/lint";
import * as csstree from "css-tree";
import {
  extractKeyframesNameToken,
  extractKeyframeSelectorOffsets,
  getCssSyntaxErrorDetails,
  isValidDeclaration,
  parseCss,
  parseKeyframesAtrule,
  shorthandProperties,
} from "@webstudio-is/css-data";
import {
  calcKeyframeOffsets,
  createKeyframesId,
  formatKeyframeOffset,
  getKeyframesCssName,
  getKeyframesId,
  hyphenateProperty,
  isAllowedKeyframesScope,
  isGlobalKeyframesValue,
  isKeyframesProperty,
  isLocalKeyframesValue,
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
    const id = getKeyframesId(declaration.property);
    if (!isAllowedKeyframesScope(id, declaration.value, allowGlobalNames)) {
      continue;
    }
    owned.push({
      property: declaration.property,
      value: declaration.value,
    });
  }
  return owned;
};

export const getOwnedLocalKeyframeProperties = (
  styles: ReadonlyMap<string, StyleDecl>,
  styleSourceId: string
): Set<KeyframesProperty> => {
  const owned = new Set<KeyframesProperty>();
  for (const declaration of styles.values()) {
    if (
      declaration.styleSourceId === styleSourceId &&
      isStatelessKeyframesState(declaration.state) &&
      isKeyframesProperty(declaration.property) &&
      isLocalKeyframesValue(declaration.value)
    ) {
      owned.add(declaration.property);
    }
  }
  return owned;
};

export const getOwnedGlobalKeyframePropertiesByName = (
  styles: ReadonlyMap<string, StyleDecl>,
  styleSourceId: string
): Map<string, KeyframesProperty> => {
  const owned = new Map<string, KeyframesProperty>();
  for (const declaration of styles.values()) {
    if (
      declaration.styleSourceId === styleSourceId &&
      isStatelessKeyframesState(declaration.state) &&
      isKeyframesProperty(declaration.property) &&
      isGlobalKeyframesValue(declaration.value) &&
      !owned.has(declaration.value.name)
    ) {
      owned.set(declaration.value.name, declaration.property);
    }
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
  const header = toKeyframesProperty(getKeyframesCssName(property, value));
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

const resolveKeyframesRuleProperty = (
  rawName: string,
  options: {
    localKeyframeProperties?: ReadonlySet<KeyframesProperty>;
    globalKeyframePropertiesByName?: ReadonlyMap<string, KeyframesProperty>;
    globalIdNamespace?: string;
  }
): { property: KeyframesProperty; isLocal: boolean } => {
  const literalProperty = toKeyframesProperty(rawName);
  if (options.localKeyframeProperties?.has(literalProperty)) {
    return { property: literalProperty, isLocal: true };
  }
  const existingGlobalProperty =
    options.globalKeyframePropertiesByName?.get(rawName);
  if (existingGlobalProperty !== undefined) {
    return { property: existingGlobalProperty, isLocal: false };
  }
  const id = createKeyframesId(
    `${options.globalIdNamespace ?? "global"}:global:${rawName}`
  );
  return { property: toKeyframesProperty(id), isLocal: false };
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
    localKeyframeProperties?: ReadonlySet<KeyframesProperty>;
    globalKeyframePropertiesByName?: ReadonlyMap<string, KeyframesProperty>;
    globalIdNamespace?: string;
  } = {}
): KeyframesRuleRange[] => {
  if (source.trim() === "") {
    return [];
  }
  const allowGlobalNames = options.allowGlobalNames ?? true;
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
    const resolved = resolveKeyframesRuleProperty(name, options);
    if (allowGlobalNames === false && resolved.isLocal === false) {
      continue;
    }
    ruleRanges.push(
      createKeyframesRuleRange(node, name, resolved.property, source.length)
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
    const childFrom = child.loc?.start.offset ?? blockFrom;
    const childTo = child.loc?.end.offset ?? blockTo;
    if (child.type !== "Declaration") {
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
    if (child.property.startsWith("--")) {
      draftCssVars.set(child.property, csstree.generate(child.value).trim());
    }
    declarations.push({ node: child, from: childFrom, to: childTo });
  }

  for (const { node, from, to } of declarations) {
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

    const parsed = parseCss(`.ws-kf{${rawText}}`, draftCssVars);
    const hasInvalidValue = parsed.styles.some(
      (style) => style.value.type === "invalid"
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
    localKeyframeProperties?: ReadonlySet<KeyframesProperty>;
    globalKeyframePropertiesByName?: ReadonlyMap<string, KeyframesProperty>;
    globalIdNamespace?: string;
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
    const resolved =
      rawName !== undefined && isValidKeyframesName(rawName)
        ? resolveKeyframesRuleProperty(rawName, options)
        : undefined;
    if (resolved !== undefined) {
      mentionedProperties.add(resolved.property);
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

    if (rawName === undefined || resolved === undefined) {
      canDelete = false;
      diagnostics.push({
        from,
        to: headerTo,
        severity: "error",
        message: "Invalid @keyframes name.",
      });
      continue;
    }

    if (!allowGlobalNames && !resolved.isLocal) {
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
      createKeyframesRuleRange(node, rawName, resolved.property, source.length)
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

    const parsedProperty = resolved.property;
    const previousRange = previousValidRanges.get(parsedProperty);
    if (previousRange !== undefined) {
      overriddenRanges.push(previousRange);
    }
    previousValidRanges.set(parsedProperty, { from, to });
    keyframes.set(
      parsedProperty,
      resolved.isLocal ? parsed.value : { ...parsed.value, name: parsed.name }
    );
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
