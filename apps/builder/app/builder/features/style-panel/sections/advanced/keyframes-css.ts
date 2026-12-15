import type { Diagnostic } from "@codemirror/lint";
import * as csstree from "css-tree";
import {
  getCssSyntaxErrorDetails,
  isValidDeclaration,
  parseCss,
  parseKeyframesAtrule,
  shorthandProperties,
} from "@webstudio-is/css-data";
import {
  calcKeyframeOffsets,
  formatKeyframeOffset,
  getKeyframesName,
  hyphenateProperty,
  isKeyframesProperty,
  isLocalKeyframesName,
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
  nameFrom: number;
  nameTo: number;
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

export const isStatelessKeyframesDecl = (
  declaration: Pick<StyleDecl, "state">
): boolean => declaration.state === undefined || declaration.state === "";

export const isEligibleKeyframesName = (
  name: string,
  allowGlobalNames: boolean
): boolean =>
  isValidKeyframesName(name) &&
  (allowGlobalNames || isLocalKeyframesName(name));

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
      !isStatelessKeyframesDecl(declaration) ||
      !isKeyframesProperty(declaration.property) ||
      declaration.value.type !== "keyframes" ||
      declaration.value.hidden === true
    ) {
      continue;
    }
    const name = getKeyframesName(declaration.property);
    if (!isEligibleKeyframesName(name, allowGlobalNames)) {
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
  property: CssProperty,
  value: KeyframesValue
) => {
  if (value.hidden === true) {
    return;
  }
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
    return `${property} {}`;
  }
  return `${property} {\n${frames.join("\n")}\n}`;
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

const extractKeyframesName = (
  node: csstree.Atrule
): { name: string; from: number; to: number } | undefined => {
  if (node.prelude === null || node.prelude.type !== "AtrulePrelude") {
    return undefined;
  }
  const parts = node.prelude.children
    .toArray()
    .filter((child) => child.type !== "WhiteSpace" && child.type !== "Comment");
  if (parts.length !== 1) {
    return undefined;
  }
  const [first] = parts;
  if (first.loc === null) {
    return undefined;
  }
  if (first.type === "Identifier") {
    return {
      name: csstree.ident.decode(first.name),
      from: first.loc.start.offset,
      to: first.loc.end.offset,
    };
  }
  if (first.type === "String") {
    return {
      name: first.value,
      from: first.loc.start.offset,
      to: first.loc.end.offset,
    };
  }
  return undefined;
};

const isValidKeyframeSelectorNode = (selectorNode: csstree.CssNode) => {
  if (selectorNode.type !== "Selector") {
    return false;
  }
  const childNodes: csstree.CssNode[] = selectorNode.children.toArray();
  const parts = childNodes.filter(
    (node) => node.type !== "WhiteSpace" && node.type !== "Comment"
  );
  if (parts.length !== 1) {
    return false;
  }
  const [part] = parts;
  if (part.type === "TypeSelector" || part.type === "Identifier") {
    const keyword = part.name.toLowerCase();
    return keyword === "from" || keyword === "to";
  }
  if (part.type === "Percentage") {
    const percent = Number(part.value);
    return Number.isFinite(percent) && percent >= 0 && percent <= 100;
  }
  return false;
};

const isValidKeyframeSelectorList = (prelude: csstree.CssNode | null) => {
  if (prelude === null || prelude.type !== "SelectorList") {
    return false;
  }
  let count = 0;
  for (const selectorNode of prelude.children) {
    if (!isValidKeyframeSelectorNode(selectorNode)) {
      return false;
    }
    count += 1;
  }
  return count > 0;
};

const validateStopBlock = (
  source: string,
  block: csstree.Block,
  cssVars: Map<string, string>,
  diagnostics: Diagnostic[]
): boolean => {
  const blockFrom = block.loc?.start.offset ?? 0;
  const blockTo = block.loc?.end.offset ?? source.length;
  const innerFrom = Math.min(blockFrom + 1, blockTo);
  const innerTo =
    blockTo > innerFrom && source[blockTo - 1] === "}" ? blockTo - 1 : blockTo;
  const innerText = source.slice(innerFrom, innerTo);

  let hasErrors = false;
  let declarationListAst: csstree.CssNode | undefined;
  try {
    declarationListAst = csstree.parse(innerText, {
      context: "declarationList",
      positions: true,
      onParseError: (error) => {
        hasErrors = true;
        const offset = Math.min(innerFrom + error.offset, source.length);
        diagnostics.push({
          from: offset,
          to: Math.min(source.length, offset + 1),
          severity: "error",
          message: error.message,
        });
      },
    });
  } catch (error) {
    hasErrors = true;
    diagnostics.push({
      from: innerFrom,
      to: innerTo,
      severity: "error",
      message: String(error),
    });
    return false;
  }

  if (declarationListAst.type !== "DeclarationList") {
    return !hasErrors;
  }

  const draftCssVars = new Map(cssVars);
  const declarations: Array<{
    node: csstree.Declaration;
    from: number;
    to: number;
  }> = [];

  for (const child of declarationListAst.children) {
    const childFrom = innerFrom + (child.loc?.start.offset ?? 0);
    const childTo = innerFrom + (child.loc?.end.offset ?? innerText.length);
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
    ast = csstree.parse(source, {
      positions: true,
      onParseError: (error) => {
        canDelete = false;
        parseErrorCount += 1;
        const offset = Math.min(error.offset, source.length);
        diagnostics.push({
          from: offset,
          to: Math.min(source.length, offset + 1),
          severity: "error",
          message: error.message,
        });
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
    const offset = Math.min(
      wholeSyntaxError.offset ?? source.length,
      source.length
    );
    diagnostics.push({
      from: Math.max(0, Math.min(offset, source.length)),
      to: Math.min(source.length, Math.max(offset, 0) + 1),
      severity: "error",
      message: wholeSyntaxError.message,
    });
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

    const extractedName = extractKeyframesName(node);
    const rawName = extractedName?.name;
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

    if (rawName === undefined || !isValidKeyframesName(rawName)) {
      canDelete = false;
      diagnostics.push({
        from,
        to: headerTo,
        severity: "error",
        message: "Invalid @keyframes name.",
      });
      continue;
    }

    if (!allowGlobalNames && !isLocalKeyframesName(rawName)) {
      canDelete = false;
      diagnostics.push({
        from,
        to: headerTo,
        severity: "error",
        message: "Global @keyframes can only be defined on Global Root.",
      });
      continue;
    }

    ruleRanges.push({
      property: property!,
      name: rawName,
      from,
      to,
      headerFrom: from,
      headerTo,
      nameFrom: extractedName!.from,
      nameTo: extractedName!.to,
    });

    const ruleSlice = source.slice(from, to);
    if (getCssSyntaxErrorDetails(ruleSlice) !== undefined) {
      canDelete = false;
      continue;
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
      if (!isValidKeyframeSelectorList(child.prelude)) {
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

    const parsedProperty = toKeyframesProperty(parsed.name);
    const previousRange = previousValidRanges.get(parsedProperty);
    if (previousRange !== undefined) {
      overriddenRanges.push(previousRange);
    }
    previousValidRanges.set(parsedProperty, { from, to });
    keyframes.set(parsedProperty, parsed.value);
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
