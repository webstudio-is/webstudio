import { camelCase } from "change-case";
import * as csstree from "css-tree";
import {
  isKeyframesProperty,
  isStandaloneMediaQueryList,
  isValidKeyframesName,
  parseMediaQueryCondition,
  serializeMediaFeature,
  type MediaConditionNode,
  type StyleValue,
  type CssProperty,
  type StyleProperty,
  type KeyframesValue,
  type KeyframeItem,
} from "@webstudio-is/css-engine";
import {
  isValidDeclaration,
  parseCssValue as parseCssValueLonghand,
  parseCssVar,
  isValidCustomPropertyValue,
} from "./parse-css-value";
import { expandShorthands } from "./shorthands";
import { properties } from "./__generated__/properties";
import { shorthandProperties } from "./__generated__/shorthand-properties";

const shorthandSet = new Set<string>(shorthandProperties);
const supportedPrefixedPropertySet = new Set([
  ...Object.keys(properties).filter((property) => property.startsWith("-")),
  ...shorthandProperties.filter((property) => property.startsWith("-")),
]);

// css-tree exposes `skip` as a Symbol on the walk function itself.
// Returning it from an enter() callback prevents descent into child nodes.
const walkSkip = (csstree.walk as unknown as { skip: symbol }).skip;

export type ParsedStyleDecl = {
  breakpoint?: string;
  selector: string;
  state?: string;
  property: CssProperty;
  value: StyleValue;
};

export const parseSingleCssDeclaration = (
  declarationCss: string,
  expectedProperty: string
): {
  declaration?: { property: string; value: string };
  errors: string[];
} => {
  let root: csstree.CssNode;
  let parseError = false;
  try {
    root = csstree.parse(`a{${declarationCss}}`, {
      onParseError: () => {
        parseError = true;
      },
    });
  } catch {
    return { errors: ["Invalid CSS declaration"] };
  }
  if (parseError) {
    return { errors: ["Invalid CSS declaration"] };
  }
  if (root.type !== "StyleSheet") {
    return { errors: ["Expected one CSS rule"] };
  }
  const rules = root.children.toArray();
  const rule = rules[0];
  if (
    rules.length !== 1 ||
    rule?.type !== "Rule" ||
    csstree.generate(rule.prelude) !== "a"
  ) {
    return { errors: ["Expected one CSS rule"] };
  }
  const declarations = rule.block.children.toArray();
  const declaration = declarations[0];
  if (
    declarations.length !== 1 ||
    declaration?.type !== "Declaration" ||
    declaration.property !== expectedProperty
  ) {
    return { errors: ["Expected one CSS declaration"] };
  }
  return {
    declaration: {
      property: declaration.property,
      value: csstree.generate(declaration.value),
    },
    errors: [],
  };
};

export type CssSyntaxError = {
  message: string;
  offset?: number;
};

const getCssErrorOffset = (error: unknown, maxOffset: number) =>
  typeof (error as { offset?: unknown })?.offset === "number"
    ? Math.min((error as { offset: number }).offset, maxOffset)
    : undefined;

export const extractKeyframesNameToken = (
  node: csstree.Atrule
): string | undefined => {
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
  if (first.type === "Identifier") {
    return csstree.ident.decode(first.name);
  }
  if (first.type === "String") {
    return first.value;
  }
  return undefined;
};

export const parseValidatedCssStylesheet = (
  css: string
): {
  ast?: csstree.StyleSheet;
  children?: csstree.CssNode[];
  error?: CssSyntaxError;
} => {
  if (css.trim().length === 0) {
    return {
      ast: {
        type: "StyleSheet",
        loc: null,
        children: new csstree.List(),
      },
      children: [],
    };
  }
  const endRule = ".__webstudio_css_end__{--webstudio-css-end:1}";
  let syntaxError: CssSyntaxError | undefined;
  try {
    const stylesheet = csstree.parse(`${css}\n${endRule}`, {
      positions: true,
      onParseError: (
        error: { message: string; offset?: number },
        fallbackNode?: csstree.CssNode | null
      ) => {
        // css-tree's Condition parser speculatively tries SupportsDeclaration
        // with fallbackNode === null before parsing selector()/nested Condition.
        if (fallbackNode === null) {
          return;
        }
        syntaxError ??= {
          message: error.message,
          offset: getCssErrorOffset(error, css.length),
        };
      },
    });
    if (syntaxError !== undefined) {
      return { error: syntaxError };
    }
    if (stylesheet.type !== "StyleSheet") {
      return {
        error: { message: "Unexpected input", offset: 0 },
      };
    }
    const children = stylesheet.children.toArray();
    const lastRule = children.at(-1);
    if (lastRule?.type !== "Rule" || csstree.generate(lastRule) !== endRule) {
      return {
        error: { message: "Unexpected end of input", offset: css.length },
      };
    }
    const trimmedChildren = children.slice(0, -1);
    return {
      ast: {
        type: "StyleSheet",
        loc: stylesheet.loc,
        children: new csstree.List().fromArray(
          trimmedChildren
        ) as csstree.StyleSheet["children"],
      },
      children: trimmedChildren,
    };
  } catch (error) {
    return {
      error: {
        message:
          error instanceof Error && error.message.length > 0
            ? error.message
            : "Unexpected input",
        offset: getCssErrorOffset(error, css.length),
      },
    };
  }
};

export const getCssSyntaxErrorDetails = (
  css: string
): CssSyntaxError | undefined => parseValidatedCssStylesheet(css).error;

export const hasCssSyntaxError = (css: string): boolean =>
  getCssSyntaxErrorDetails(css) !== undefined;

export const isBareCssStylesheet = (source: string): boolean => {
  const { children, error } = parseValidatedCssStylesheet(source);
  return (
    error === undefined &&
    (children?.some((node) => node.type === "Rule" || node.type === "Atrule") ??
      false)
  );
};

export const hasUnsupportedCssTemplateRules = (
  source: string,
  // Callers that already parsed `.styles{ ${source} }` may pass the stylesheet AST to avoid reparsing.
  parsedWrappedAst?: csstree.CssNode
): boolean => {
  try {
    let rootNode: csstree.CssNode;
    if (parsedWrappedAst !== undefined) {
      if (
        parsedWrappedAst.type !== "StyleSheet" ||
        parsedWrappedAst.children.size !== 1
      ) {
        return true;
      }
      const wrapperRule = parsedWrappedAst.children.first;
      if (wrapperRule?.type !== "Rule" || wrapperRule.block === null) {
        return true;
      }
      rootNode = wrapperRule.block;
    } else {
      rootNode = csstree.parse(source, { context: "declarationList" });
    }
    let unsupported = false;
    let declarationDepth = 0;
    csstree.walk(rootNode, {
      enter(node) {
        if (node.type === "Declaration") {
          declarationDepth += 1;
        }
        if (node.type === "Atrule" && node.name.toLowerCase() === "keyframes") {
          if (getSupportedKeyframesName(node) === undefined) {
            unsupported = true;
          }
          return walkSkip;
        }
        if (
          node.type === "Rule" ||
          (node.type === "Raw" &&
            declarationDepth === 0 &&
            !/^[\s;]*$/.test(node.value)) ||
          (node.type === "Atrule" && node.name.toLowerCase() !== "media")
        ) {
          unsupported = true;
          return walkSkip;
        }
      },
      leave(node) {
        if (node.type === "Declaration") {
          declarationDepth -= 1;
        }
      },
    });
    return unsupported;
  } catch {
    return false;
  }
};

const prefixes = ["webkit", "moz", "ms", "o"];
const prefixRegex = new RegExp(`^-(${prefixes.join("|")})-`);

const normalizeProperty = (property: string): CssProperty => {
  if (isKeyframesProperty(property)) {
    return property;
  }
  // convert unprefixed used by webflow version into prefixed one
  if (property === "tap-highlight-color") {
    return "-webkit-tap-highlight-color";
  }
  if (property === "font-smoothing") {
    return "-webkit-font-smoothing";
  }
  if (supportedPrefixedPropertySet.has(property)) {
    return property as CssProperty;
  }
  // remove old or unexpected prefixes
  return property.replace(prefixRegex, "") as CssProperty;
};

const normalizeDeclarationProperty = (property: string): CssProperty =>
  normalizeProperty(
    property.startsWith("--") ? property : property.toLowerCase()
  );

/**
 * Store prefixed properties without change
 * and convert to camel case only unprefixed properties
 * @todo stop converting to camel case and use hyphenated format
 */
export const camelCaseProperty = (
  property: CssProperty | StyleProperty
): StyleProperty => {
  if (isKeyframesProperty(property)) {
    return property;
  }
  property = normalizeProperty(property) as CssProperty | StyleProperty;
  // these are manually added with pascal case
  if (
    property === "-webkit-font-smoothing" ||
    property === "WebkitFontSmoothing"
  ) {
    return "WebkitFontSmoothing";
  }
  if (
    property === "-moz-osx-font-smoothing" ||
    property === "MozOsxFontSmoothing"
  ) {
    return "MozOsxFontSmoothing";
  }
  if (property.startsWith("-")) {
    return property as StyleProperty;
  }
  return camelCase(property) as StyleProperty;
};

const parseCssValue = (property: CssProperty, value: string) => {
  if (property.startsWith("--")) {
    return new Map([[property, parseCssValueLonghand(property, value)]]);
  }
  const expanded = new Map(expandShorthands([[property, value]]));
  const final = new Map<CssProperty, StyleValue>();
  for (const [property, value] of expanded) {
    final.set(property, parseCssValueLonghand(property, value));
  }
  return final;
};

/**
 * Recursively resolve all var() references in a CSS value string.
 * Handles nested var() in fallbacks (e.g. var(--a, var(--b))).
 * Returns `walkSkip` from enter() to prevent double-processing nested nodes.
 *
 * Resolution order per var(): direct custom property → cssVars → inline fallback
 * (fallback is itself recursively resolved if it contains var()).
 *
 * Returns undefined when the value contains no var() (fast path) or when the
 * recursion depth limit is exceeded.
 */
const hasVarFunction = (value: string) => /var\(/i.test(value);

const resolveVars = (
  value: string,
  customProperties: Map<string, string>,
  cssVars: Map<string, string> | undefined,
  depth = 0
):
  | { resolved: string; dropped: string[]; usedCssVarsSubstitution: boolean }
  | undefined => {
  if (!hasVarFunction(value) || depth > 8) {
    return;
  }

  let ast: csstree.CssNode;
  try {
    ast = csstree.parse(value, { context: "value", positions: true });
  } catch {
    return;
  }

  const subs: Array<{ start: number; end: number; text: string }> = [];
  const dropped: string[] = [];
  let usedCssVarsSubstitution = false;

  csstree.walk(ast, {
    visit: "Function",
    enter(node) {
      const fnNode = node as csstree.FunctionNode;
      if (fnNode.name.toLowerCase() !== "var" || !fnNode.loc) {
        return;
      }
      const varRef = parseCssVar(fnNode);
      if (!varRef) {
        return walkSkip;
      }

      const direct =
        customProperties.get(`--${varRef.value}`) ??
        cssVars?.get(`--${varRef.value}`);

      if (direct !== undefined) {
        if (!customProperties.has(`--${varRef.value}`)) {
          usedCssVarsSubstitution = true;
        }
        subs.push({
          start: fnNode.loc.start.offset,
          end: fnNode.loc.end.offset,
          text: direct,
        });
        return walkSkip;
      }

      // Try inline fallback — may itself contain var() references.
      if (varRef.fallback?.type === "unparsed") {
        const fbValue = varRef.fallback.value;
        // If the fallback itself has no var(), use it directly.
        // Otherwise recursively resolve any nested vars inside it.
        const fallbackResult = hasVarFunction(fbValue)
          ? resolveVars(fbValue, customProperties, cssVars, depth + 1)
          : { resolved: fbValue, dropped: [] };
        if (
          fallbackResult !== undefined &&
          fallbackResult.dropped.length === 0
        ) {
          subs.push({
            start: fnNode.loc.start.offset,
            end: fnNode.loc.end.offset,
            text: fallbackResult.resolved,
          });
          return walkSkip;
        }
      }

      dropped.push(`--${varRef.value}`);
      return walkSkip;
    },
  });

  let resolved = value;
  for (const s of [...subs].reverse()) {
    resolved = resolved.slice(0, s.start) + s.text + resolved.slice(s.end);
  }
  // Substituted text may itself contain var() references (transitive vars).
  // Re-resolve until no more substitutions are possible.
  if (resolved !== value && hasVarFunction(resolved)) {
    const deeper = resolveVars(resolved, customProperties, cssVars, depth + 1);
    if (deeper) {
      return {
        resolved: deeper.resolved,
        dropped: [...new Set([...dropped, ...deeper.dropped])],
        usedCssVarsSubstitution:
          usedCssVarsSubstitution || deeper.usedCssVarsSubstitution,
      };
    }
  }
  return { resolved, dropped, usedCssVarsSubstitution };
};

const directVarShorthandMaxTokens = new Map<string, number>([
  ...[
    "margin",
    "padding",
    "inset",
    "scroll-margin",
    "scroll-padding",
    "border-width",
    "border-style",
    "border-color",
  ].map((p) => [p, 4] as const),
  ...[
    "border",
    "border-inline",
    "border-inline-start",
    "border-inline-end",
    "border-block",
    "border-block-start",
    "border-block-end",
    "border-top",
    "border-right",
    "border-bottom",
    "border-left",
    "outline",
  ].map((p) => [p, 3] as const),
  ...[
    "margin-inline",
    "margin-block",
    "padding-inline",
    "padding-block",
    "inset-inline",
    "inset-block",
    "scroll-margin-inline",
    "scroll-margin-block",
    "scroll-padding-inline",
    "scroll-padding-block",
    "border-inline-width",
    "border-inline-style",
    "border-inline-color",
    "border-block-width",
    "border-block-style",
    "border-block-color",
    "gap",
    "grid-gap",
    "overflow",
    "overscroll-behavior",
    "place-content",
    "place-items",
    "place-self",
  ].map((p) => [p, 2] as const),
]);

const getMeaningfulValueNodes = (ast: csstree.CssNode): csstree.CssNode[] =>
  ast.type === "Value"
    ? ast.children
        .toArray()
        .filter(
          (child) => child.type !== "WhiteSpace" && child.type !== "Comment"
        )
    : [];

const collectVarNodeTexts = (ast: csstree.CssNode): string[] => {
  const vars: string[] = [];
  csstree.walk(ast, {
    visit: "Function",
    enter(node) {
      if ((node as csstree.FunctionNode).name.toLowerCase() === "var") {
        vars.push(csstree.generate(node));
        return walkSkip;
      }
    },
  });
  return vars;
};

const canDirectlyExpandShorthandWithVars = (
  property: string,
  nodes: csstree.CssNode[]
): boolean => {
  if (nodes.length === 0) {
    return false;
  }
  if (property === "border-radius") {
    const slashIndex = nodes.findIndex(
      (node) => node.type === "Operator" && node.value === "/"
    );
    if (
      nodes.some(
        (node, index) => node.type === "Operator" && index !== slashIndex
      )
    ) {
      return false;
    }
    return slashIndex === -1
      ? nodes.length <= 4
      : slashIndex >= 1 &&
          slashIndex <= 4 &&
          nodes.length - slashIndex - 1 >= 1 &&
          nodes.length - slashIndex - 1 <= 4;
  }
  const maxTokens = directVarShorthandMaxTokens.get(property);
  return (
    maxTokens !== undefined &&
    nodes.length <= maxTokens &&
    nodes.every((node) => node.type !== "Operator")
  );
};

const tryParseValueAst = (value: string): csstree.Value | undefined => {
  try {
    const ast = csstree.parse(value, { context: "value" });
    return ast.type === "Value" ? ast : undefined;
  } catch {
    return undefined;
  }
};

const isSingleNonOperatorToken = (value: string): boolean => {
  const ast = tryParseValueAst(value);
  if (ast === undefined) {
    return false;
  }
  const nodes = getMeaningfulValueNodes(ast);
  return nodes.length === 1 && nodes[0]?.type !== "Operator";
};

const hasUnsafeTopLevelVarExpansion = (
  nodes: csstree.CssNode[],
  customProperties: Map<string, string>,
  cssVars: Map<string, string>
): boolean => {
  for (const node of nodes) {
    if (node.type !== "Function" || node.name.toLowerCase() !== "var") {
      continue;
    }
    const varText = csstree.generate(node);
    const resolved = resolveVars(varText, customProperties, cssVars);
    if (resolved !== undefined) {
      if (resolved.dropped.length > 0) {
        if (resolved.resolved !== varText) {
          return true;
        }
      } else if (isSingleNonOperatorToken(resolved.resolved) === false) {
        return true;
      }
    }
    const parsedVar = parseCssVar(node);
    if (parsedVar?.fallback?.type === "unparsed") {
      const fallbackValue = parsedVar.fallback.value;
      if (isSingleNonOperatorToken(fallbackValue) === false) {
        return true;
      }
      const fallbackAst = tryParseValueAst(fallbackValue);
      if (
        fallbackAst !== undefined &&
        hasUnsafeTopLevelVarExpansion(
          getMeaningfulValueNodes(fallbackAst),
          customProperties,
          cssVars
        )
      ) {
        return true;
      }
    }
  }
  return false;
};

const parseShorthandWithPreservedVars = (
  property: CssProperty,
  valueNode: csstree.Value,
  stringValue: string,
  rawValue: string | undefined,
  customProperties: Map<string, string>,
  cssVars: Map<string, string>
): Map<CssProperty, StyleValue> => {
  if (isValidCustomPropertyValue(rawValue ?? stringValue) === false) {
    return new Map([[property, { type: "invalid", value: stringValue }]]);
  }

  const meaningfulNodes = getMeaningfulValueNodes(valueNode);
  const inputVars = collectVarNodeTexts(valueNode);

  // If any top-level var() resolves (or falls back) to zero tokens, multiple
  // tokens, or a separator operator such as `/`, keep the authored shorthand
  // rather than expanding into invalid or semantically shifted longhands.
  const hasUnsafeVarExpansion = hasUnsafeTopLevelVarExpansion(
    meaningfulNodes,
    customProperties,
    cssVars
  );

  if (
    hasUnsafeVarExpansion === false &&
    canDirectlyExpandShorthandWithVars(property, meaningfulNodes)
  ) {
    const expanded = expandShorthands([[property, stringValue]]);
    const parsedLonghands = new Map<CssProperty, StyleValue>();
    const expandedVars = new Set<string>();
    let validExpansion = expanded.length > 0;

    for (const [longhandProperty, expandedValue] of expanded) {
      const parsedValue = parseCssValueLonghand(
        longhandProperty,
        expandedValue
      );
      if (
        parsedValue.type === "invalid" ||
        parsedValue.type === "guaranteedInvalid"
      ) {
        validExpansion = false;
        break;
      }
      parsedLonghands.set(longhandProperty, parsedValue);
      const expandedAst = tryParseValueAst(expandedValue);
      if (expandedAst !== undefined) {
        for (const varText of collectVarNodeTexts(expandedAst)) {
          expandedVars.add(varText);
        }
      }
    }

    if (
      validExpansion &&
      inputVars.every((varText) => expandedVars.has(varText))
    ) {
      return parsedLonghands;
    }
  }

  return new Map([[property, { type: "unparsed", value: stringValue }]]);
};

const preserveOriginalVarLonghands = (
  property: string,
  value: string,
  parsedCss: Map<CssProperty, StyleValue>
) => {
  const originalExpanded = new Map(expandShorthands([[property, value]]));
  const wholeValueVarText = getWholeValueFallbacklessVarText(value);

  for (const [prop, expandedValue] of originalExpanded) {
    if (!expandedValue.includes("var(")) {
      continue;
    }
    parsedCss.set(
      prop as CssProperty,
      parseCssValueLonghand(prop as CssProperty, expandedValue)
    );
  }

  // Recover var()->longhand mapping when shorthand expansion drops
  // the var() token (e.g. outline/border cases that default to currentcolor).
  for (const varText of getVarTexts(value)) {
    const varName = getVarNameFromVarText(varText);
    if (varName === undefined) {
      continue;
    }

    const placeholder = inferVarPlaceholder(varName);
    if (placeholder === undefined) {
      continue;
    }

    const substituted = value.split(varText).join(placeholder);
    const expandedWithPlaceholder = new Map(
      expandShorthands([[property, substituted]])
    );
    const normalizedPlaceholder = normalizeCssValueText(placeholder);

    for (const [prop, expandedValue] of expandedWithPlaceholder) {
      if (normalizeCssValueText(expandedValue) !== normalizedPlaceholder) {
        continue;
      }

      parsedCss.set(
        prop as CssProperty,
        parseCssValueLonghand(prop as CssProperty, varText)
      );
    }
  }

  if (wholeValueVarText !== undefined) {
    const preservedVarLonghands = new Map<CssProperty, StyleValue>();

    for (const prop of parsedCss.keys()) {
      preservedVarLonghands.set(
        prop,
        parseCssValueLonghand(prop, wholeValueVarText)
      );
    }

    if (preservedVarLonghands.size > 0) {
      return preservedVarLonghands;
    }
  }

  const hasAnyPreservedVar = [...parsedCss.values()].some((styleValue) => {
    const serialized = JSON.stringify(styleValue);
    return serialized.includes('"type":"var"') || serialized.includes("var(");
  });

  const firstVarText = getVarTexts(value)[0];

  if (firstVarText !== undefined) {
    for (const [prop, styleValue] of parsedCss) {
      if (styleValue.type !== "invalid") {
        continue;
      }
      parsedCss.set(prop, parseCssValueLonghand(prop, firstVarText));
    }
  }

  // Last-resort authored-var preservation for unresolved shorthand vars.
  // Some complex shorthands (animation/background/mask/transition/...) still
  // don't provide enough signal for placeholder-based longhand mapping.
  // When no var() survived at all, keep the first unresolved var() on all
  // parsed longhands so authored references are not lost.
  if (!hasAnyPreservedVar) {
    if (firstVarText !== undefined) {
      for (const prop of parsedCss.keys()) {
        parsedCss.set(prop, parseCssValueLonghand(prop, firstVarText));
      }
    }
  }

  // css-tree shorthand expansion doesn't currently recover background-image
  // from authored gradient shorthands that still contain var() references.
  if (
    property === "background" &&
    value.includes("gradient(") &&
    value.includes("var(")
  ) {
    parsedCss.set(
      "background-image",
      parseCssValueLonghand("background-image", value)
    );
  }

  return parsedCss;
};

const preserveOriginalBackgroundImageVars = (
  property: string,
  value: string,
  parsedCss: Map<CssProperty, StyleValue>
) => {
  if (
    property === "background" &&
    value.includes("gradient(") &&
    value.includes("var(")
  ) {
    parsedCss.set(
      "background-image",
      parseCssValueLonghand("background-image", value)
    );
  }

  return parsedCss;
};

const getSingleFallbacklessVarText = (value: string): string | undefined => {
  try {
    const ast = csstree.parse(value, { context: "value" });
    const vars: string[] = [];
    let hasFallback = false;

    csstree.walk(ast, {
      visit: "Function",
      enter(node) {
        const fnNode = node as csstree.FunctionNode;
        if (fnNode.name !== "var") {
          return;
        }
        const parsedVar = parseCssVar(fnNode);
        if (!parsedVar || parsedVar.fallback !== undefined) {
          hasFallback = true;
          return walkSkip;
        }
        vars.push(csstree.generate(fnNode));
      },
    });

    if (hasFallback || vars.length !== 1) {
      return;
    }

    return vars[0];
  } catch {
    return;
  }
};

const getVarTexts = (value: string): string[] => {
  try {
    const ast = csstree.parse(value, { context: "value" });
    const vars: string[] = [];

    csstree.walk(ast, {
      visit: "Function",
      enter(node) {
        const fnNode = node as csstree.FunctionNode;
        if (fnNode.name !== "var") {
          return;
        }
        const parsedVar = parseCssVar(fnNode);
        if (!parsedVar) {
          return;
        }
        vars.push(csstree.generate(fnNode));
      },
    });

    return [...new Set(vars)];
  } catch {
    return [];
  }
};

const getVarNameFromVarText = (varText: string): string | undefined => {
  const match = varText.trim().match(/^var\(\s*(--[\w-]+)/);
  return match?.[1];
};

const normalizeCssValueText = (value: string): string => {
  try {
    return csstree.generate(csstree.parse(value, { context: "value" }));
  } catch {
    return value;
  }
};

const inferVarPlaceholder = (varName: string): string | undefined => {
  if (/(^|-)color(s)?($|-)|(^|-)fill($|-)|(^|-)stroke($|-)/.test(varName)) {
    return "rgb(1,2,3)";
  }
  if (/(^|-)style($|-)|(^|-)line($|-)/.test(varName)) {
    return "solid";
  }
  if (
    /(^|-)(width|height|size|radius|thickness|offset|gap|inset|spacing|margin|padding)($|-)/.test(
      varName
    )
  ) {
    return "1px";
  }
  if (/(^|-)opacity($|-)/.test(varName)) {
    return "0.5";
  }
  return;
};

const getWholeValueFallbacklessVarText = (
  value: string
): string | undefined => {
  const singleVarText = getSingleFallbacklessVarText(value);
  if (singleVarText === undefined) {
    return;
  }

  try {
    const normalizedValue = csstree.generate(
      csstree.parse(value, { context: "value" })
    );
    if (normalizedValue !== singleVarText) {
      return;
    }
    return singleVarText;
  } catch {
    return;
  }
};

const hasOnlyFallbacklessVars = (value: string): boolean => {
  let hasVar = false;

  try {
    const ast = csstree.parse(value, { context: "value" });
    let allFallbackless = true;

    csstree.walk(ast, {
      visit: "Function",
      enter(node) {
        const fnNode = node as csstree.FunctionNode;
        if (fnNode.name !== "var") {
          return;
        }
        const parsedVar = parseCssVar(fnNode);
        if (!parsedVar) {
          allFallbackless = false;
          return walkSkip;
        }
        hasVar = true;
        if (parsedVar.fallback !== undefined) {
          allFallbackless = false;
          return walkSkip;
        }
      },
    });

    return hasVar && allFallbackless;
  } catch {
    return false;
  }
};

// css-tree keeps escaped selector identifiers as-is.
// Example: `.border-\[color\:var\(--border-color\)\]` is parsed with
// node.name = "border-\\[color\\:var\\(--border-color\\)\\]".
// We unescape it so class names match authored HTML class attributes.
const unescapeCssIdentifier = (value: string): string =>
  value.replace(/\\([0-9a-fA-F]{1,6}\s?|.)/g, (_match, escaped: string) => {
    const hexMatch = escaped.match(/^([0-9a-fA-F]{1,6})\s?$/);
    if (hexMatch) {
      const codePoint = Number.parseInt(hexMatch[1], 16);
      return String.fromCodePoint(codePoint);
    }
    return escaped;
  });

/**
 * Substitute var() references in a shorthand value then expand the result.
 * Works for any shorthand (background, border, transition, font…).
 *
 * Returns undefined when the value contains no var() (fast path).
 * Returns { result: empty Map, droppedVars } when all vars are unresolvable.
 * Returns { result: parsed Map, droppedVars } when some vars resolved and
 * some did not — droppedVars is non-empty and an error should be reported,
 * but the partially-resolved value is still attempted (may produce invalid).
 *
 * Special case — cross-rule single var():
 * When the entire shorthand value is exactly one var(--x) and --x is defined
 * only in cssVars (not in the same-rule customProperties), the var() reference
 * is preserved in the expanded longhands instead of being inlined.  The
 * resolved value is used solely to guide shorthand expansion (i.e. to decide
 * which longhand sub-property the value belongs to).  Longhands whose
 * expanded string differs from the resolved var value are stored as concrete
 * (reset/initial) values, while the one longhand that received the var's
 * value is stored as var(--x).
 */
const substituteVarsInShorthand = (
  property: string,
  value: string,
  customProperties: Map<string, string>,
  cssVars?: Map<string, string>
):
  | { result: Map<CssProperty, StyleValue>; droppedVars: string[] }
  | undefined => {
  // Cross-rule single-var preservation: when the whole shorthand value is a
  // single var(--x) whose definition lives in another rule (cssVars only),
  // expand with the resolved concrete value to find the right sub-property,
  // but store the original var() text instead of the concrete value.
  //
  // Two sub-cases:
  //   Single-token var  (--clr: #f00 → background: var(--clr))
  //     expandShorthands maps one longhand to the resolved token; that
  //     longhand gets var(), reset longhands get their concrete defaults.
  //
  //   Multi-token var  (--b: 2px solid red → border: var(--b))
  //     No individual longhand string equals the full resolved text, so
  //     var() is assigned to ALL longhands (the var controls all of them).
  //
  // resolvedText is normalised through csstree so that values like
  // `rgb(255, 0, 0)` (with spaces) compare equal to the `rgb(255,0,0)`
  // that expandShorthands produces.
  const crossRuleVarMatch = value.trim().match(/^var\(\s*(--[\w-]+)[^)]*\)$/);
  if (crossRuleVarMatch !== null && cssVars !== undefined) {
    const varName = crossRuleVarMatch[1];
    if (!customProperties.has(varName) && cssVars.has(varName)) {
      const initialResolved = cssVars.get(varName)!.trim();
      const transitiveResolution = initialResolved.includes("var(")
        ? resolveVars(initialResolved, customProperties, cssVars)
        : undefined;
      const rawResolved =
        transitiveResolution !== undefined &&
        transitiveResolution.dropped.length === 0
          ? transitiveResolution.resolved.trim()
          : initialResolved;
      let normalizedResolved = rawResolved;
      try {
        normalizedResolved = csstree.generate(
          csstree.parse(rawResolved, { context: "value" })
        );
      } catch {
        // keep rawResolved if parsing fails
      }

      const expandedStrings = new Map(
        expandShorthands([[property, normalizedResolved]])
      );
      const anyMatch = [...expandedStrings.values()].some(
        (s) => s === normalizedResolved
      );

      const originalVarText = value.trim();
      const result = new Map<CssProperty, StyleValue>();
      for (const [prop, expandedStr] of expandedStrings) {
        if (!anyMatch || expandedStr === normalizedResolved) {
          // Multi-token var (no match anywhere) → preserve var() on every
          // longhand. Single-token var → preserve var() only on the longhand(s)
          // that actually received the var's value.
          result.set(
            prop as CssProperty,
            parseCssValueLonghand(prop as CssProperty, originalVarText)
          );
        } else {
          // Longhand received a reset/default value — store it as concrete.
          result.set(
            prop as CssProperty,
            parseCssValueLonghand(prop as CssProperty, expandedStr)
          );
        }
      }
      return { result, droppedVars: [] };
    }
  }

  const resolution = resolveVars(value, customProperties, cssVars);
  if (resolution === undefined) {
    return;
  }

  const { resolved, dropped } = resolution;
  const { usedCssVarsSubstitution } = resolution;

  // An unresolved var() can represent any transition/animation part (or several parts).
  // Keep the shorthand for the browser instead of guessing its longhands.
  if (
    (property === "transition" || property === "animation") &&
    dropped.length > 0
  ) {
    return {
      result: new Map<CssProperty, StyleValue>([
        [normalizeProperty(property), { type: "unparsed", value }],
      ]),
      droppedVars: [],
    };
  }

  if (resolved === value) {
    // No substitution happened.
    if (dropped.length === 0) {
      // No recognizable var() nodes — let caller fall through to default.
      return;
    }
    if (hasOnlyFallbacklessVars(value)) {
      const parsed = preserveOriginalVarLonghands(
        property,
        value,
        parseCssValue(property as CssProperty, value)
      );
      if (parsed.size > 0) {
        return {
          result: parsed,
          droppedVars: dropped,
        };
      }
    }
    // All vars were unresolvable — signal that the property will be dropped.
    return { result: new Map(), droppedVars: dropped };
  }

  let parsed = parseCssValue(property as CssProperty, resolved);

  if (value.includes("var(") && usedCssVarsSubstitution) {
    parsed = preserveOriginalBackgroundImageVars(property, value, parsed);
  }

  return {
    result: parsed,
    droppedVars: dropped,
  };
};

export const parseCssAst = (input: string): csstree.CssNode | undefined => {
  try {
    return csstree.parse(input, { positions: true });
  } catch {
    return;
  }
};

const getRawDeclarationValue = (
  css: string | undefined,
  declaration: csstree.Declaration
) => {
  const loc = declaration.value.loc;
  if (css === undefined || loc === null) {
    return;
  }
  return css.slice(loc.start.offset, loc.end.offset).trim();
};

const getDeclarationStringValue = (
  property: CssProperty,
  node: csstree.Declaration,
  css?: string
): string => {
  if (property.startsWith("--")) {
    const rawValue =
      getRawDeclarationValue(css, node) ?? csstree.generate(node.value).trim();
    return isValidCustomPropertyValue(rawValue)
      ? normalizeCustomPropertyValue(rawValue)
      : rawValue;
  }
  return csstree.generate(node.value).trim();
};

const parseDeclarationNode = (
  node: csstree.Declaration,
  {
    css,
    customProperties,
    cssVars,
    preserveShorthandVariables,
    errors,
  }: {
    css?: string;
    customProperties: Map<string, string>;
    cssVars: Map<string, string>;
    preserveShorthandVariables?: boolean;
    errors: string[];
  }
): Map<CssProperty, StyleValue> | undefined => {
  const property = normalizeDeclarationProperty(node.property);
  const stringValue = getDeclarationStringValue(property, node, css);

  let parsedCss: Map<CssProperty, StyleValue>;
  if (shorthandSet.has(property)) {
    const valueAst =
      node.value.type === "Value" ? node.value : tryParseValueAst(stringValue);
    if (
      preserveShorthandVariables &&
      valueAst !== undefined &&
      collectVarNodeTexts(valueAst).length > 0
    ) {
      parsedCss = parseShorthandWithPreservedVars(
        property,
        valueAst,
        stringValue,
        getRawDeclarationValue(css, node),
        customProperties,
        cssVars
      );
    } else {
      const substituted = substituteVarsInShorthand(
        property,
        stringValue,
        customProperties,
        cssVars
      );
      if (substituted !== undefined) {
        parsedCss = substituted.result;
        for (const varName of substituted.droppedVars) {
          errors.push(
            `"${property}" was not applied because ${varName} could not be resolved`
          );
        }
      } else {
        parsedCss = parseCssValue(property, stringValue);
      }
    }
  } else {
    parsedCss = parseCssValue(property, stringValue);
  }

  if (
    property.startsWith("--") &&
    [...parsedCss.values()].some((value) => value.type === "invalid")
  ) {
    errors.push(`"${property}" was not applied because its value is invalid`);
    return undefined;
  }

  return parsedCss;
};

const normalizeCustomPropertyValue = (value: string) => {
  if (value === "") {
    return value;
  }
  try {
    return csstree.generate(csstree.parse(value, { context: "value" }));
  } catch {
    return value;
  }
};

type Selector = {
  name: string;
  state?: string;
};

export type ParseCssResult = {
  styles: ParsedStyleDecl[];
  errors: string[];
};

/**
 * Extract all CSS custom property (--*) declarations from a CSS string,
 * regardless of which selector rule they appear in.
 * Useful when CSS from multiple rules (e.g. Tailwind utility classes) needs
 * to be resolved together as if they apply to the same element.
 */
const collectCustomProperties = (
  rootNode: csstree.CssNode,
  css: string,
  target: Map<string, string>
) => {
  csstree.walk(rootNode, {
    enter(node) {
      if (node.type === "Atrule" && node.name.toLowerCase() !== "media") {
        return walkSkip;
      }
      if (node.type !== "Declaration") {
        return;
      }
      const prop = normalizeDeclarationProperty(node.property);
      if (prop.startsWith("--")) {
        const value = getRawDeclarationValue(css, node);
        if (value !== undefined && isValidCustomPropertyValue(value)) {
          target.set(prop, normalizeCustomPropertyValue(value));
        }
      }
    },
  });
};

export const extractCssCustomProperties = (
  css: string,
  parsedAst?: csstree.CssNode
): Map<string, string> => {
  const map = new Map<string, string>();
  const ast = parsedAst ?? parseCssAst(css);
  if (ast === undefined) {
    return map;
  }
  collectCustomProperties(ast, css, map);
  return map;
};

const parseDefaultSelector = (node: csstree.Selector): Selector | undefined => {
  let selector: Selector | undefined = undefined;
  const children = node.children.toArray();
  const startsWithNesting = children[0]?.type === "NestingSelector";
  const isNestedStateSelector =
    startsWithNesting &&
    children
      .slice(1)
      .every(
        (child) =>
          child.type === "AttributeSelector" ||
          child.type === "PseudoClassSelector" ||
          child.type === "PseudoElementSelector"
      );
  for (let index = 0; index < children.length; index += 1) {
    const childNode = children[index];
    let name: string = "";
    let state: string | undefined;
    switch (childNode.type) {
      case "TypeSelector":
        name = childNode.name;
        break;
      case "ClassSelector":
        name = `.${childNode.name}`;
        break;
      case "IdSelector":
        name = `#${childNode.name}`;
        break;
      case "AttributeSelector":
        // for example &[data-state=active] or &[data-state="open"][data-side="top"]
        if (isNestedStateSelector) {
          state = csstree.generate(childNode);
        } else {
          name = csstree.generate(childNode);
        }
        break;
      case "PseudoClassSelector": {
        // First pseudo selector is not a state but an element selector, e.g. :root
        if (selector) {
          state = csstree.generate(childNode);
        } else {
          name = csstree.generate(childNode);
        }
        break;
      }
      case "PseudoElementSelector":
        state = csstree.generate(childNode);
        break;
      case "Combinator":
        // " " vs " > "
        name = childNode.name === " " ? childNode.name : ` ${childNode.name} `;
        break;
    }

    if (selector) {
      selector.name += name;
      if (state) {
        selector.state = `${selector.state ?? ""}${state}`;
      }
    } else {
      selector = { name, state };
    }
  }
  return selector;
};

export const parseTemplateSelector = (selector: csstree.Selector): Selector => {
  const children = selector.children.toArray();
  if (children[0]?.type === "NestingSelector") {
    let state = "";
    for (let index = 1; index < children.length; index += 1) {
      const childNode = children[index];
      if (childNode.type === "Combinator") {
        state +=
          childNode.name === " " ? childNode.name : ` ${childNode.name} `;
      } else {
        state += csstree.generate(childNode);
      }
    }
    return {
      name: ".styles",
      ...(state ? { state } : {}),
    };
  }
  return (
    parseDefaultSelector(selector) ?? {
      name: csstree.generate(selector),
    }
  );
};

export const parseCss = (
  css: string,
  cssVars: Map<string, string>,
  // Callers may reuse a css-tree AST parsed with positions: true.
  parsedAst?: csstree.CssNode,
  options: {
    preserveShorthandVariables?: boolean;
    preserveNonPixelWidth?: boolean;
    parseSelector?: (selector: csstree.Selector) => Selector;
  } = {}
): ParseCssResult => {
  const ast = parsedAst ?? parseCssAst(css);
  const stylesMap = new Map<string, ParsedStyleDecl>();
  const errors: string[] = [];

  if (ast === undefined) {
    return { styles: [], errors };
  }

  // Track context as we traverse — use stacks to support nested @media and @keyframes
  const atruleStack: csstree.Atrule[] = [];
  const ruleStack: csstree.Rule[] = [];
  // Custom properties declared in the current rule, used to resolve var() in shorthand expansion.
  // Pre-populated for each rule (two-pass) so that forward references like
  //   border-color: rgb(x y z / var(--op));  --op: 0.6;
  // resolve correctly regardless of declaration order.
  const customProperties = new Map<string, string>();
  const mediaPreludeCache = new Map<
    csstree.Atrule,
    { valid: boolean; breakpoint?: string }
  >();

  const isInsideUnsupportedAtrule = () =>
    atruleStack.some((atrule) => atrule.name.toLowerCase() !== "media");

  const collectRuleCustomProperties = (rule: csstree.Rule) => {
    customProperties.clear();
    collectCustomProperties(rule, css, customProperties);
  };

  csstree.walk(ast, {
    enter(node) {
      if (node.type === "Atrule") {
        atruleStack.push(node);
      } else if (node.type === "Rule") {
        ruleStack.push(node);
        if (isInsideUnsupportedAtrule() === false) {
          collectRuleCustomProperties(node);
        }
      }
    },
    leave(node) {
      if (node.type === "Atrule") {
        atruleStack.pop();
      } else if (node.type === "Rule") {
        ruleStack.pop();
        const parentRule = ruleStack.at(-1);
        if (parentRule !== undefined && isInsideUnsupportedAtrule() === false) {
          collectRuleCustomProperties(parentRule);
        }
      }

      const currentRule = ruleStack.at(-1);

      // Process declarations
      if (
        node.type !== "Declaration" ||
        !currentRule ||
        currentRule.prelude.type === undefined
      ) {
        return;
      }

      // All enclosing at-rules must be @media — reject @supports, @keyframes, etc.
      if (isInsideUnsupportedAtrule()) {
        return;
      }

      // Collect and flatten all enclosing @media preludes without mutating the AST
      const mediaResult = getMediaBreakpointFromStack(atruleStack, {
        strict: false,
        preserveNonPixelWidth: options.preserveNonPixelWidth,
        cache: mediaPreludeCache,
      });
      if (
        mediaResult.valid === false ||
        currentRule.prelude.type !== "SelectorList"
      ) {
        return;
      }
      const breakpoint = mediaResult.breakpoint;

      const selectors: Selector[] = [];

      for (const node of currentRule.prelude.children) {
        if (node.type !== "Selector") {
          continue;
        }
        if (options.parseSelector !== undefined) {
          selectors.push(options.parseSelector(node));
          continue;
        }
        const selector = parseDefaultSelector(node);
        if (selector) {
          selectors.push(selector);
        }
      }

      const parsedCss = parseDeclarationNode(node, {
        css,
        customProperties,
        cssVars,
        preserveShorthandVariables: options.preserveShorthandVariables,
        errors,
      });
      if (parsedCss === undefined) {
        return;
      }

      for (const { name: selector, state } of selectors) {
        for (const [prop, value] of parsedCss) {
          const normalizedProperty = normalizeProperty(prop);
          const styleDecl: ParsedStyleDecl = {
            selector,
            property: normalizedProperty,
            value,
          };
          if (breakpoint) {
            styleDecl.breakpoint = breakpoint;
          }
          if (state) {
            styleDecl.state = state;
          }

          // deduplicate styles within selector and state by using map
          stylesMap.set(
            `${breakpoint}:${selector}:${state}:${normalizedProperty}`,
            styleDecl
          );
        }
      }
    },
  });

  return { styles: Array.from(stylesMap.values()), errors };
};

export type ParsedClassSelector = {
  /** Token name: "card" for .card, "card__title" for .card .title */
  tokenName: string;
  /** Target class names (the last segment): ["card"] or ["title"] */
  classNames: string[];
  /**
   * Non-class selector suffixes on the target: attribute selectors, pseudo-classes, pseudo-elements.
   * e.g. ["[disabled]"] for .btn[disabled], [":hover"] for .card:hover
   */
  states?: string[];
  /**
   * Ancestor constraints for nested selectors (e.g., .card .title).
   * Ordered from outermost to innermost ancestor.
   * Each entry's combinator describes the relationship to the next segment.
   */
  ancestors?: Array<{
    classNames: string[];
    combinator: "descendant" | "child";
  }>;
};

/**
 * Parse a selector string and determine if it's a class-based selector
 * suitable for token extraction. Uses css-tree to handle the full CSS
 * selector spec.
 *
 * Supports simple selectors, compound selectors, and nested selectors
 * using descendant (" ") and child (">") combinators where ALL segments
 * are class-based.
 *
 * Supported patterns:
 *   .card                      → { tokenName: "card", classNames: ["card"] }
 *   .card.active               → { tokenName: "card.active", classNames: ["card", "active"] }
 *   .btn[disabled]             → { tokenName: "btn", ..., states: ["[disabled]"] }
 *   .card:hover                → { tokenName: "card", ..., states: [":hover"] }
 *   .card .title               → { tokenName: "card__title", ..., ancestors: [{classNames:["card"], combinator:"descendant"}] }
 *   .card > .title             → { tokenName: "card__title", ..., ancestors: [{classNames:["card"], combinator:"child"}] }
 *   .a .b .c                   → { tokenName: "a__b__c", ..., ancestors: [{..,"descendant"},{..,"descendant"}] }
 *   .card > .title:hover       → { tokenName: "card__title", ..., states: [":hover"], ancestors: [...] }
 *
 * Returns undefined for:
 * - Selectors with sibling combinators (+, ~)
 * - Selectors with non-class nodes in ancestor segments (e.g., .card h1, h1 .card)
 * - Pure element/id selectors
 */
export const parseClassBasedSelector = (
  selector: string
): ParsedClassSelector | undefined => {
  let ast: csstree.CssNode;
  try {
    ast = csstree.parse(selector, { context: "selector" });
  } catch {
    return undefined;
  }

  if (ast.type !== "Selector") {
    return undefined;
  }

  const children = ast.children.toArray();
  if (children.length === 0) {
    return undefined;
  }

  // First node must be a ClassSelector
  if (children[0].type !== "ClassSelector") {
    return undefined;
  }

  // Split children into segments at Combinator nodes
  type Segment = {
    nodes: csstree.CssNode[];
    combinator?: "descendant" | "child";
  };
  const segments: Segment[] = [];
  let currentNodes: csstree.CssNode[] = [];

  for (const child of children) {
    if (child.type === "Combinator") {
      if (child.name === " ") {
        segments.push({ nodes: currentNodes, combinator: "descendant" });
      } else if (child.name === ">") {
        segments.push({ nodes: currentNodes, combinator: "child" });
      } else {
        // Sibling combinators (+, ~) — reject
        return undefined;
      }
      currentNodes = [];
    } else {
      currentNodes.push(child);
    }
  }
  // Push the last (target) segment
  segments.push({ nodes: currentNodes });

  // Validate all segments and extract class names
  const ancestors: Array<{
    classNames: string[];
    combinator: "descendant" | "child";
  }> = [];

  // Process ancestor segments (all except the last)
  for (let i = 0; i < segments.length - 1; i++) {
    const segment = segments[i];
    const segClassNames: string[] = [];
    for (const node of segment.nodes) {
      if (node.type === "ClassSelector") {
        segClassNames.push(unescapeCssIdentifier(node.name));
      } else {
        // Non-class node in an ancestor segment — reject
        return undefined;
      }
    }
    if (segClassNames.length === 0) {
      return undefined;
    }
    ancestors.push({
      classNames: segClassNames,
      combinator: segment.combinator!,
    });
  }

  // Process the last (target) segment
  const lastSegment = segments[segments.length - 1];
  const classNames: string[] = [];
  const states: string[] = [];

  for (const node of lastSegment.nodes) {
    switch (node.type) {
      case "ClassSelector":
        classNames.push(unescapeCssIdentifier(node.name));
        break;
      case "AttributeSelector":
      case "PseudoClassSelector":
      case "PseudoElementSelector":
        states.push(csstree.generate(node));
        break;
      default:
        return undefined;
    }
  }

  if (classNames.length === 0) {
    return undefined;
  }

  // Build token name: join segment class names with "__"
  const segmentNames = [
    ...ancestors.map((a) =>
      a.classNames.length === 1 ? a.classNames[0] : a.classNames.join(".")
    ),
    classNames.length === 1 ? classNames[0] : classNames.join("."),
  ];
  const tokenName = segmentNames.join("__");

  return {
    tokenName,
    classNames,
    ...(states.length > 0 ? { states } : {}),
    ...(ancestors.length > 0 ? { ancestors } : {}),
  };
};

export type ParsedBreakpoint = {
  minWidth?: number;
  maxWidth?: number;
  condition?: string;
};

const hasUnsupportedMediaAstNode = (node: csstree.CssNode): boolean => {
  let unsupported = false;
  csstree.walk(node, (child) => {
    if (child.type === "GeneralEnclosed" || child.type === "Raw") {
      unsupported = true;
    }
  });
  return unsupported;
};

const canonicalizeMediaQueryValueNode = (node: csstree.CssNode): void => {
  if (node.type === "Feature") {
    node.name = node.name.toLowerCase();
  } else if (node.type === "Dimension") {
    node.unit = node.unit.toLowerCase();
  } else if (node.type === "Identifier" || node.type === "Function") {
    if (!node.name.startsWith("--")) {
      node.name = node.name.toLowerCase();
    }
  }
};

const canonicalizeMediaQueryListAst = (ast: csstree.CssNode): void => {
  csstree.walk(ast, (node) => {
    if (node.type === "MediaQuery") {
      if (node.modifier !== null) {
        node.modifier = node.modifier.toLowerCase();
      }
      if (node.mediaType !== null) {
        node.mediaType = node.mediaType.toLowerCase();
        if (
          node.modifier === null &&
          node.mediaType === "all" &&
          node.condition !== null
        ) {
          node.mediaType = null;
        }
      }
    } else {
      canonicalizeMediaQueryValueNode(node);
    }
  });
};

const unwrapMediaFeatureCondition = (parenthesized: string): string => {
  if (
    parenthesized.startsWith("(") &&
    !parenthesized.startsWith("((") &&
    parenthesized.endsWith(")")
  ) {
    const unwrapped = parenthesized.slice(1, -1);
    if (isStandaloneMediaQueryList(unwrapped) === false) {
      return unwrapped;
    }
  }
  return parenthesized;
};

const isValidWidthBreakpoint = ({
  minWidth,
  maxWidth,
}: Pick<ParsedBreakpoint, "minWidth" | "maxWidth">): boolean =>
  (minWidth !== undefined || maxWidth !== undefined) &&
  (minWidth === undefined || Number.isFinite(minWidth)) &&
  (maxWidth === undefined || Number.isFinite(maxWidth)) &&
  (minWidth === undefined || maxWidth === undefined || minWidth < maxWidth);

const collectAndMediaFeatures = (
  node: MediaConditionNode
): Array<{ name: string; value: string | null }> | undefined => {
  if (node.type === "feature") {
    return [{ name: node.name, value: node.value }];
  }
  if (node.type === "logical" && node.operator === "and") {
    const features: Array<{ name: string; value: string | null }> = [];
    for (const operand of node.operands) {
      const nested = collectAndMediaFeatures(operand);
      if (nested === undefined) {
        return undefined;
      }
      features.push(...nested);
    }
    return features;
  }
  return undefined;
};

const normalizeMediaQueryList = (queryList: string): string | undefined => {
  try {
    let syntaxError = false;
    const ast = csstree.parse(queryList, {
      context: "mediaQueryList",
      onParseError: (
        _error: { message: string },
        fallbackNode?: csstree.CssNode | null
      ) => {
        if (fallbackNode !== null) {
          syntaxError = true;
        }
      },
    });
    if (syntaxError || ast.type !== "MediaQueryList") {
      return undefined;
    }
    canonicalizeMediaQueryListAst(ast);
    return ast.children
      .toArray()
      .map((query) => csstree.generate(query))
      .join(", ");
  } catch {
    return undefined;
  }
};

export const parseMediaQuery = (
  mediaQuery: string,
  options: { preserveNonPixelWidth?: boolean } = {}
): undefined | ParsedBreakpoint => {
  let ast: csstree.CssNode;
  try {
    ast = csstree.parse(mediaQuery, { context: "mediaQuery" });
  } catch {
    return;
  }
  let minWidth: undefined | number;
  let maxWidth: undefined | number;
  let unsupported = false;
  const otherFeatures: string[] = [];

  csstree.walk(ast, (node) => {
    if (node.type === "MediaQuery") {
      const mediaType = node.mediaType?.toLowerCase() ?? null;
      if (mediaType !== null && mediaType !== "screen" && mediaType !== "all") {
        unsupported = true;
      }
      const modifier = node.modifier?.toLowerCase() ?? null;
      if (modifier !== null && modifier !== "only") {
        unsupported = true;
      }
    }
    if (node.type === "FeatureRange" || node.type === "GeneralEnclosed") {
      unsupported = true;
    }
    if (node.type === "Condition") {
      for (const child of node.children) {
        if (child.type === "Identifier" && child.name.toLowerCase() !== "and") {
          unsupported = true;
        }
      }
    }
    if (node.type === "Feature") {
      const featureName = node.name.toLowerCase();
      if (featureName === "min-width" || featureName === "max-width") {
        if (node.value?.type !== "Dimension") {
          unsupported = true;
        } else if (node.value.unit.toLowerCase() === "px") {
          const value = Number(node.value.value);
          if (Number.isFinite(value) === false) {
            unsupported = true;
          } else if (featureName === "min-width") {
            minWidth =
              minWidth === undefined ? value : Math.max(minWidth, value);
          } else {
            maxWidth =
              maxWidth === undefined ? value : Math.min(maxWidth, value);
          }
        } else if (options.preserveNonPixelWidth) {
          otherFeatures.push(
            `${featureName}:${node.value.value}${node.value.unit.toLowerCase()}`
          );
        } else {
          unsupported = true;
        }
      } else {
        // Capture any other media feature as custom condition
        node.name = featureName;
        if (node.value !== null) {
          csstree.walk(node.value, canonicalizeMediaQueryValueNode);
        }
        const generated = csstree.generate(node);
        // Remove outer parentheses if present
        let cleaned =
          generated.startsWith("(") && generated.endsWith(")")
            ? generated.slice(1, -1)
            : generated;
        // Normalize whitespace: remove spaces around colons for consistency
        cleaned = cleaned.replace(/\s*:\s*/g, ":");
        otherFeatures.push(cleaned);
      }
    }
  });

  if (unsupported) {
    return;
  }

  const condition =
    otherFeatures.length > 1
      ? otherFeatures.map((feature) => `(${feature})`).join(" and ")
      : otherFeatures[0] === undefined
        ? undefined
        : unwrapMediaFeatureCondition(`(${otherFeatures[0]})`);

  const hasWidth = minWidth !== undefined || maxWidth !== undefined;

  // If there's a custom condition and no width, return only condition
  if (condition !== undefined && !hasWidth) {
    return { condition };
  }

  if (!hasWidth && condition === undefined) {
    return;
  }

  return {
    ...(minWidth !== undefined ? { minWidth } : {}),
    ...(maxWidth !== undefined ? { maxWidth } : {}),
    ...(condition !== undefined ? { condition } : {}),
  };
};

export const parseMediaQueryToBreakpointOptions = (
  mediaQuery: string
): ParsedBreakpoint | undefined => {
  const parsed = parseMediaQuery(mediaQuery);
  if (parsed === undefined) {
    return undefined;
  }
  if (parsed.condition !== undefined) {
    const conditionParts: string[] = [];
    if (parsed.minWidth !== undefined) {
      conditionParts.push(`min-width:${parsed.minWidth}px`);
    }
    if (parsed.maxWidth !== undefined) {
      conditionParts.push(`max-width:${parsed.maxWidth}px`);
    }
    const normalizedCondition = parsed.condition
      .trim()
      .replace(/\s*:\s*/g, ":")
      .replace(/\s+/g, " ");
    if (conditionParts.length === 0) {
      return { condition: normalizedCondition };
    }
    const widthParts = conditionParts.map((part) => `(${part})`);
    const formattedCondition = normalizedCondition.startsWith("(")
      ? normalizedCondition
      : `(${normalizedCondition})`;
    return { condition: [...widthParts, formattedCondition].join(" and ") };
  }
  if (parsed.minWidth !== undefined || parsed.maxWidth !== undefined) {
    if (isValidWidthBreakpoint(parsed) === false) {
      return {
        condition: `(min-width:${parsed.minWidth}px) and (max-width:${parsed.maxWidth}px)`,
      };
    }
    return {
      ...(parsed.minWidth !== undefined ? { minWidth: parsed.minWidth } : {}),
      ...(parsed.maxWidth !== undefined ? { maxWidth: parsed.maxWidth } : {}),
    };
  }
  return undefined;
};

export const normalizeMediaCondition = (
  condition: string | undefined
): string | undefined => {
  if (condition === undefined) {
    return undefined;
  }
  const trimmed = condition.trim();
  if (trimmed === "") {
    return "";
  }
  const parsed = parseMediaQueryCondition(trimmed);
  if (parsed !== undefined) {
    if (parsed.queries.length === 1) {
      const [onlyQuery] = parsed.queries;
      if (
        onlyQuery.modifier === null &&
        (onlyQuery.mediaType === null ||
          onlyQuery.mediaType.toLowerCase() === "all") &&
        onlyQuery.condition !== null
      ) {
        const features = collectAndMediaFeatures(onlyQuery.condition);
        if (features !== undefined && features.length > 0) {
          const parenthesized = features
            .map(({ name, value }) => serializeMediaFeature(name, value))
            .join(" and ");
          const parsedOptions =
            parseMediaQueryToBreakpointOptions(parenthesized);
          if (parsedOptions?.condition !== undefined) {
            return parsedOptions.condition;
          }
          const normalizedList = normalizeMediaQueryList(parenthesized);
          if (normalizedList !== undefined) {
            return features.length === 1
              ? unwrapMediaFeatureCondition(normalizedList)
              : normalizedList;
          }
          return features.length === 1
            ? unwrapMediaFeatureCondition(parenthesized)
            : parenthesized;
        }
        if (onlyQuery.condition.type === "raw") {
          const normalizedRange = normalizeMediaQueryList(
            onlyQuery.condition.text
          );
          if (normalizedRange !== undefined) {
            return unwrapMediaFeatureCondition(normalizedRange);
          }
        }
      }
    }
    if (parsed.wrappedAsFeature === false) {
      const normalizedQueryList = normalizeMediaQueryList(trimmed);
      if (normalizedQueryList !== undefined) {
        return normalizedQueryList;
      }
    }
  }
  return trimmed.replace(/\s*:\s*/g, ":").replace(/\s+/g, " ");
};

const classifyAllMediaBreakpoint = (
  breakpoint: string,
  parsed: NonNullable<ReturnType<typeof parseMediaQueryCondition>>
): ParsedBreakpoint => {
  if (parsed.queries.length === 1 && parsed.queries[0].condition !== null) {
    const onlyCondition = parsed.queries[0].condition;
    const features = collectAndMediaFeatures(onlyCondition);
    if (
      features !== undefined &&
      features.length >= 1 &&
      features.length <= 2
    ) {
      const featureNames = features.map((feature) =>
        feature.name.toLowerCase()
      );
      if (
        featureNames.every(
          (name) => name === "min-width" || name === "max-width"
        ) &&
        new Set(featureNames).size === featureNames.length
      ) {
        const widthMedia = parseMediaQuery(breakpoint);
        if (
          widthMedia !== undefined &&
          widthMedia.condition === undefined &&
          isValidWidthBreakpoint(widthMedia)
        ) {
          return widthMedia;
        }
      }
    }
    if (onlyCondition.type === "feature" || onlyCondition.type === "raw") {
      return { condition: unwrapMediaFeatureCondition(breakpoint) };
    }
  }
  return { condition: breakpoint };
};

export const parseAllMediaPrelude = (
  prelude: csstree.Atrule["prelude"]
):
  | { valid: false }
  | { valid: true; breakpoint?: string; media?: ParsedBreakpoint } => {
  if (
    prelude === null ||
    prelude.type !== "AtrulePrelude" ||
    hasUnsupportedMediaAstNode(prelude)
  ) {
    return { valid: false };
  }
  const rawPrelude = csstree.generate(prelude).trim();
  const parsed = parseMediaQueryCondition(rawPrelude);
  if (
    parsed === undefined ||
    parsed.wrappedAsFeature ||
    parsed.queries.length === 0
  ) {
    return { valid: false };
  }
  if (
    parsed.queries.length === 1 &&
    parsed.queries[0].modifier === null &&
    parsed.queries[0].mediaType?.toLowerCase() === "all" &&
    parsed.queries[0].condition === null
  ) {
    return { valid: true };
  }
  if (
    parsed.queries.some(
      (query) =>
        query.modifier !== null ||
        (query.mediaType !== null && query.mediaType.toLowerCase() !== "all") ||
        query.condition === null
    )
  ) {
    return { valid: false };
  }
  const cloned = csstree.clone(prelude);
  canonicalizeMediaQueryListAst(cloned);
  const breakpoint = csstree.generate(cloned).trim();
  if (breakpoint === "") {
    return { valid: true };
  }
  return {
    valid: true,
    breakpoint,
    media: classifyAllMediaBreakpoint(breakpoint, parsed),
  };
};

export const combineAllMediaBreakpoints = (
  breakpoints: ReadonlyArray<string>
):
  | { valid: false }
  | { valid: true; breakpoint?: string; media?: ParsedBreakpoint } => {
  if (breakpoints.length === 0) {
    return { valid: true };
  }
  if (breakpoints.length === 1) {
    const [only] = breakpoints;
    const parsed = parseMediaQueryCondition(only);
    if (
      parsed === undefined ||
      parsed.wrappedAsFeature ||
      parsed.queries.length === 0
    ) {
      return { valid: false };
    }
    return {
      valid: true,
      breakpoint: only,
      media: classifyAllMediaBreakpoint(only, parsed),
    };
  }
  // Combining with `and` (matching getMediaBreakpointFromStack) is only valid
  // when every stacked breakpoint is a single media query rather than a comma list.
  for (const part of breakpoints) {
    const parsedPart = parseMediaQueryCondition(part);
    if (
      parsedPart === undefined ||
      parsedPart.wrappedAsFeature ||
      parsedPart.queries.length !== 1
    ) {
      return { valid: false };
    }
  }
  const combined = breakpoints.join(" and ");
  const parsedCombined = parseMediaQueryCondition(combined);
  if (
    parsedCombined === undefined ||
    parsedCombined.wrappedAsFeature ||
    parsedCombined.queries.length !== 1 ||
    parsedCombined.queries[0].modifier !== null ||
    parsedCombined.queries[0].mediaType !== null ||
    parsedCombined.queries[0].condition === null
  ) {
    return { valid: false };
  }
  return {
    valid: true,
    breakpoint: combined,
    media: classifyAllMediaBreakpoint(combined, parsedCombined),
  };
};

export type ParsedKeyframesRule = {
  breakpoint?: string;
  name: string;
  value: KeyframesValue;
};

const parseKeyframeSelectorNodeOffset = (
  selectorNode: csstree.CssNode
): number | undefined => {
  if (selectorNode.type !== "Selector") {
    return undefined;
  }
  const childNodes: csstree.CssNode[] = selectorNode.children.toArray();
  const parts = childNodes.filter(
    (node) => node.type !== "WhiteSpace" && node.type !== "Comment"
  );
  if (parts.length !== 1) {
    return undefined;
  }
  const [part] = parts;
  if (part.type === "TypeSelector" || part.type === "Identifier") {
    const keyword = csstree.ident.decode(part.name).toLowerCase();
    if (keyword === "from") {
      return 0;
    }
    if (keyword === "to") {
      return 1;
    }
    return undefined;
  }
  if (part.type === "Percentage") {
    const percent = Number(part.value);
    if (Number.isFinite(percent) === false || percent < 0 || percent > 100) {
      return undefined;
    }
    return percent / 100;
  }
  return undefined;
};

export const extractKeyframeSelectorOffsets = (
  prelude: csstree.CssNode | null
): number[] | undefined => {
  if (prelude === null || prelude.type !== "SelectorList") {
    return undefined;
  }
  const offsets: number[] = [];
  for (const selectorNode of prelude.children) {
    const offset = parseKeyframeSelectorNodeOffset(selectorNode);
    if (offset === undefined) {
      return undefined;
    }
    offsets.push(offset);
  }
  return offsets.length > 0 ? offsets : undefined;
};

const INVALID_KEYFRAMES_NAME_ERROR =
  "Use a CSS identifier, such as `fade-in`. Spaces and reserved names such as `none`, `default`, and `inherit` aren’t allowed.";

type KeyframesNameValidationResult =
  | { success: true }
  | { success: false; error: string };

/**
 * Validates a CSS `@keyframes` identifier using the CSS engine's identifier
 * validator so UI inputs share the exact same rules as `@keyframes` storage
 * and emission.
 */
export const validateKeyframesName = (
  name: string
): KeyframesNameValidationResult =>
  isValidKeyframesName(name)
    ? { success: true }
    : { success: false, error: INVALID_KEYFRAMES_NAME_ERROR };

type ValidatedKeyframesStructure = {
  name: string;
  stops: Array<{
    offsets: number[];
    declarations: csstree.Declaration[];
  }>;
};

const validateKeyframesAtruleStructure = (
  node: csstree.Atrule
): ValidatedKeyframesStructure | undefined => {
  if (node.name.toLowerCase() !== "keyframes" || node.block === null) {
    return undefined;
  }
  const name = extractKeyframesNameToken(node);
  if (name === undefined || isValidKeyframesName(name) === false) {
    return undefined;
  }
  const stops: ValidatedKeyframesStructure["stops"] = [];
  for (const child of node.block.children) {
    if (child.type !== "Rule" || child.block === null) {
      return undefined;
    }
    const offsets = extractKeyframeSelectorOffsets(child.prelude);
    if (offsets === undefined) {
      return undefined;
    }
    const declarations: csstree.Declaration[] = [];
    for (const stopChild of child.block.children) {
      const stopChildNode = stopChild as csstree.CssNode;
      if (
        stopChildNode.type === "Raw" &&
        /^[\s;]*$/.test(stopChildNode.value)
      ) {
        continue;
      }
      if (stopChildNode.type !== "Declaration") {
        return undefined;
      }
      // CSS Animations 1 §3: !important declarations in keyframes are ignored.
      if (
        stopChildNode.important === true ||
        typeof stopChildNode.important === "string"
      ) {
        continue;
      }
      declarations.push(stopChildNode);
    }
    stops.push({ offsets, declarations });
  }
  return { name, stops };
};

/**
 * Validates `@keyframes` structure (name, stop selectors, declaration-only stop
 * bodies) without parsing stop declaration values.
 */
export const getSupportedKeyframesName = (
  node: csstree.Atrule
): string | undefined => validateKeyframesAtruleStructure(node)?.name;

export const parseKeyframeStopDeclarations = (
  declarations: ReadonlyArray<csstree.Declaration>,
  cssVars: Map<string, string> = new Map(),
  options: {
    css?: string;
    preserveShorthandVariables?: boolean;
    onError?: (error: {
      node: csstree.Declaration;
      property: CssProperty;
      message?: string;
    }) => void;
  } = {}
): Record<string, StyleValue> => {
  const styles: Record<string, StyleValue> = {};
  if (declarations.length === 0) {
    return styles;
  }
  const { css, preserveShorthandVariables = true, onError } = options;

  // Pre-collect stop-local custom properties for var() resolution in shorthands.
  const stopCustomProperties = new Map<string, string>();
  for (const decl of declarations) {
    const prop = normalizeDeclarationProperty(decl.property);
    if (prop.startsWith("--")) {
      const rawValue =
        getRawDeclarationValue(css, decl) ??
        csstree.generate(decl.value).trim();
      if (isValidCustomPropertyValue(rawValue)) {
        stopCustomProperties.set(prop, normalizeCustomPropertyValue(rawValue));
      }
    }
  }

  for (const decl of declarations) {
    const declProp = normalizeDeclarationProperty(decl.property);
    if (!declProp.startsWith("--")) {
      const rawValue = csstree.generate(decl.value).trim();
      if (rawValue === "") {
        onError?.({ node: decl, property: declProp });
        continue;
      }
      if (
        shorthandSet.has(declProp) &&
        !isValidDeclaration(declProp, rawValue)
      ) {
        onError?.({ node: decl, property: declProp });
        continue;
      }
    }
    const messages: string[] = [];
    const parsedDecl = parseDeclarationNode(decl, {
      css,
      customProperties: stopCustomProperties,
      cssVars,
      preserveShorthandVariables,
      errors: messages,
    });
    if (parsedDecl !== undefined) {
      if (parsedDecl.size === 0 && messages.length === 0) {
        onError?.({ node: decl, property: declProp });
      }
      for (const [prop, value] of parsedDecl) {
        const normalizedProp = normalizeDeclarationProperty(prop);
        if (value.type === "invalid" || value.type === "guaranteedInvalid") {
          onError?.({ node: decl, property: normalizedProp });
          if (value.type === "guaranteedInvalid") {
            styles[normalizedProp] = value;
          }
        } else {
          styles[normalizedProp] = value;
        }
      }
    }
    for (const message of messages) {
      onError?.({ node: decl, property: declProp, message });
    }
  }

  return styles;
};

const parseKeyframesAtruleWithErrors = (
  node: csstree.Atrule,
  cssVars: Map<string, string>,
  css?: string,
  stopErrors?: string[],
  preserveShorthandVariables?: boolean
): { name: string; value: KeyframesValue } | undefined => {
  const structure = validateKeyframesAtruleStructure(node);
  if (structure === undefined) {
    return undefined;
  }

  const stylesByOffset = new Map<number, Record<string, StyleValue>>();
  for (const { offsets, declarations } of structure.stops) {
    const stopStyles = parseKeyframeStopDeclarations(declarations, cssVars, {
      css,
      preserveShorthandVariables,
      onError:
        stopErrors === undefined
          ? undefined
          : ({ property, message }) => {
              stopErrors.push(
                message ??
                  `Invalid CSS value for property "${property}" in @keyframes`
              );
            },
    });

    for (const offset of offsets) {
      const existing = stylesByOffset.get(offset);
      stylesByOffset.set(offset, {
        ...existing,
        ...stopStyles,
      });
    }
  }

  const keyframes: KeyframeItem[] = Array.from(stylesByOffset.entries())
    .sort(([left], [right]) => left - right)
    .map(([offset, styles]) => ({ offset, styles }));

  return {
    name: structure.name,
    value: {
      type: "keyframes",
      value: keyframes,
    },
  };
};

const isValidStrictMediaBreakpoint = (
  mediaQuery: string,
  { preserveNonPixelWidth = false }: { preserveNonPixelWidth?: boolean } = {}
): boolean => {
  const parsed = parseMediaQuery(mediaQuery, { preserveNonPixelWidth });
  if (parsed === undefined) {
    return false;
  }
  const hasWidth =
    parsed.minWidth !== undefined || parsed.maxWidth !== undefined;
  if (hasWidth && parsed.condition !== undefined) {
    return false;
  }
  if (hasWidth && isValidWidthBreakpoint(parsed) === false) {
    return false;
  }
  let minWidthCount = 0;
  let maxWidthCount = 0;
  let nonPixelWidthCount = 0;
  let nonWidthCount = 0;
  try {
    const ast = csstree.parse(mediaQuery, {
      context: "atrulePrelude",
      atrule: "media",
    });
    csstree.walk(ast, (node) => {
      if (node.type !== "Feature") {
        return;
      }
      const name = node.name.toLowerCase();
      if (name === "min-width" || name === "max-width") {
        if (name === "min-width") {
          minWidthCount += 1;
        } else {
          maxWidthCount += 1;
        }
        if (
          node.value?.type === "Dimension" &&
          node.value.unit.toLowerCase() !== "px"
        ) {
          nonPixelWidthCount += 1;
        }
      } else {
        nonWidthCount += 1;
      }
    });
  } catch {
    return false;
  }
  if (minWidthCount > 1 || maxWidthCount > 1 || nonWidthCount > 1) {
    return false;
  }
  if (
    nonPixelWidthCount > 0 &&
    (nonPixelWidthCount > 1 ||
      minWidthCount + maxWidthCount > 1 ||
      nonWidthCount > 0)
  ) {
    return false;
  }
  return true;
};

const normalizeMediaPrelude = (
  prelude: csstree.Atrule["prelude"],
  {
    strict,
    preserveNonPixelWidth = false,
  }: {
    strict: boolean;
    preserveNonPixelWidth?: boolean;
  }
): { valid: boolean; breakpoint?: string } => {
  if (prelude === null || prelude.type !== "AtrulePrelude") {
    return strict ? { valid: false } : { valid: true };
  }
  let unsupported = false;
  const preludeAst = csstree.clone(prelude);
  let currentFeatureName: string | undefined;
  csstree.walk(preludeAst, {
    enter: (walkNode) => {
      if (
        strict &&
        walkNode.type === "MediaQueryList" &&
        walkNode.children.size !== 1
      ) {
        unsupported = true;
      }
      if (walkNode.type === "MediaQuery") {
        const modifier = walkNode.modifier?.toLowerCase() ?? null;
        if (modifier === "only") {
          walkNode.modifier = null;
        } else if (modifier !== null) {
          walkNode.modifier = modifier;
          if (strict) {
            unsupported = true;
          }
        }
        const mediaType = walkNode.mediaType?.toLowerCase() ?? null;
        if (
          (mediaType === "screen" || mediaType === "all") &&
          walkNode.modifier === null
        ) {
          walkNode.mediaType = null;
        } else if (mediaType !== null) {
          walkNode.mediaType = mediaType;
          if (mediaType === "print" || strict) {
            unsupported = true;
          }
        }
      }
      if (
        strict &&
        (walkNode.type === "FeatureRange" ||
          walkNode.type === "GeneralEnclosed")
      ) {
        unsupported = true;
      }
      if (strict && walkNode.type === "Condition") {
        for (const child of walkNode.children) {
          if (
            child.type === "Identifier" &&
            child.name.toLowerCase() !== "and"
          ) {
            unsupported = true;
          }
        }
      }
      canonicalizeMediaQueryValueNode(walkNode);
      if (walkNode.type === "Feature") {
        currentFeatureName = walkNode.name;
        if (
          strict &&
          (walkNode.name === "min-width" || walkNode.name === "max-width")
        ) {
          if (walkNode.value?.type !== "Dimension") {
            unsupported = true;
          } else if (
            walkNode.value.unit.toLowerCase() !== "px" &&
            preserveNonPixelWidth !== true
          ) {
            unsupported = true;
          }
        }
      }
      if (
        strict === false &&
        walkNode.type === "Dimension" &&
        (currentFeatureName === "min-width" ||
          currentFeatureName === "max-width") &&
        walkNode.unit !== "px" &&
        preserveNonPixelWidth !== true
      ) {
        unsupported = true;
      }
    },
    leave: (walkNode) => {
      if (walkNode.type === "Feature") {
        currentFeatureName = undefined;
      }
    },
  });
  if (unsupported) {
    return { valid: false };
  }
  const generated = csstree.generate(preludeAst).trim();
  if (generated === "") {
    return { valid: true };
  }
  if (
    strict &&
    !isValidStrictMediaBreakpoint(generated, { preserveNonPixelWidth })
  ) {
    return { valid: false };
  }
  return { valid: true, breakpoint: generated };
};

export const normalizeSupportedMediaPrelude = (
  prelude: csstree.Atrule["prelude"]
): { valid: boolean; breakpoint?: string } =>
  normalizeMediaPrelude(prelude, { strict: true });

export const isExtractableCssRuleMediaPrelude = (
  prelude: csstree.Atrule["prelude"]
): boolean => {
  const normalized = normalizeMediaPrelude(prelude, { strict: false });
  if (normalized.valid === false) {
    return false;
  }
  if (normalized.breakpoint === undefined) {
    return true;
  }
  return parseMediaQuery(normalized.breakpoint) !== undefined;
};

const getMediaBreakpointFromStack = (
  mediaStack: csstree.Atrule[],
  {
    strict,
    preserveNonPixelWidth = false,
    cache,
  }: {
    strict: boolean;
    preserveNonPixelWidth?: boolean;
    cache?: Map<csstree.Atrule, { valid: boolean; breakpoint?: string }>;
  }
): { valid: boolean; breakpoint?: string } => {
  if (mediaStack.length === 0) {
    return { valid: true };
  }
  const parts: string[] = [];
  for (const atrule of mediaStack) {
    let normalized = cache?.get(atrule);
    if (normalized === undefined) {
      normalized = normalizeMediaPrelude(atrule.prelude, {
        strict,
        preserveNonPixelWidth,
      });
      cache?.set(atrule, normalized);
    }
    if (normalized.valid === false) {
      return { valid: false };
    }
    if (normalized.breakpoint !== undefined) {
      parts.push(normalized.breakpoint);
    }
  }
  if (parts.length === 0) {
    return { valid: true };
  }
  if (parts.length === 1) {
    return {
      valid: true,
      breakpoint: parts[0],
    };
  }
  const combined = parts.join(" and ");
  if (
    strict &&
    !isValidStrictMediaBreakpoint(combined, { preserveNonPixelWidth })
  ) {
    return { valid: false };
  }
  return {
    valid: true,
    breakpoint: combined,
  };
};

export const analyzeCssKeyframes = (
  css: string,
  cssVars: Map<string, string> = new Map(),
  options: {
    includeNestedRules?: boolean;
    preserveShorthandVariables?: boolean;
    preserveNonPixelWidth?: boolean;
    strictMedia?: boolean;
  } = {},
  // Callers may reuse a css-tree AST parsed with positions: true.
  parsedAst?: csstree.CssNode
): {
  keyframes: ParsedKeyframesRule[];
  unextractableNames: Set<string>;
  errors: string[];
} => {
  const unextractableNames = new Set<string>();
  const results = new Map<string, ParsedKeyframesRule>();
  const errors: string[] = [];
  const ast = parsedAst ?? parseCssAst(css);
  if (ast === undefined || ast.type !== "StyleSheet") {
    return { keyframes: [], unextractableNames, errors };
  }
  const preserveShorthandVariables = options.preserveShorthandVariables ?? true;
  const strictMedia = options.strictMedia ?? true;
  const mediaPreludeCache = new Map<
    csstree.Atrule,
    { valid: boolean; breakpoint?: string }
  >();

  const visitChildren = (
    children: csstree.List<csstree.CssNode>,
    mediaStack: csstree.Atrule[],
    insideUnsupportedAtrule: boolean
  ) => {
    for (const node of children) {
      if (
        options.includeNestedRules === true &&
        node.type === "Rule" &&
        node.block !== null
      ) {
        visitChildren(node.block.children, mediaStack, insideUnsupportedAtrule);
        continue;
      }
      if (node.type !== "Atrule") {
        continue;
      }
      const lowerName = node.name.toLowerCase();
      if (lowerName === "keyframes") {
        const name = extractKeyframesNameToken(node);
        if (name === undefined) {
          continue;
        }
        const media = insideUnsupportedAtrule
          ? { valid: false as const }
          : getMediaBreakpointFromStack(mediaStack, {
              strict: strictMedia,
              preserveNonPixelWidth: options.preserveNonPixelWidth,
              cache: mediaPreludeCache,
            });
        const ruleErrors: string[] = [];
        const parsed = media.valid
          ? parseKeyframesAtruleWithErrors(
              node,
              cssVars,
              css,
              ruleErrors,
              preserveShorthandVariables
            )
          : undefined;
        if (ruleErrors.length > 0 || parsed === undefined) {
          errors.push(...ruleErrors);
          unextractableNames.add(name);
          continue;
        }
        const key = `${media.breakpoint ?? ""}:${parsed.name}`;
        results.set(key, {
          ...(media.breakpoint ? { breakpoint: media.breakpoint } : {}),
          ...parsed,
        });
        continue;
      }
      if (node.block === null) {
        continue;
      }
      if (lowerName === "media") {
        visitChildren(
          node.block.children,
          [...mediaStack, node],
          insideUnsupportedAtrule
        );
      } else {
        visitChildren(node.block.children, mediaStack, true);
      }
    }
  };

  visitChildren(ast.children, [], false);
  return {
    keyframes: Array.from(results.values()).filter(
      (rule) => unextractableNames.has(rule.name) === false
    ),
    unextractableNames,
    errors,
  };
};

export const parseCssKeyframes = (
  css: string,
  cssVars: Map<string, string> = new Map(),
  options: {
    includeNestedRules?: boolean;
    preserveShorthandVariables?: boolean;
    preserveNonPixelWidth?: boolean;
    strictMedia?: boolean;
  } = {},
  parsedAst?: csstree.CssNode
): ParsedKeyframesRule[] =>
  analyzeCssKeyframes(css, cssVars, options, parsedAst).keyframes;
