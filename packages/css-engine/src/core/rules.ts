import type { KeyframesValue, StyleValue } from "../schema";
import { toValue, type TransformValue } from "./to-value";
import { hyphenateProperty } from "./to-property";
import { prefixStyles } from "./prefixer";
import { mergeStyles } from "./merger";
import { isValidKeyframesName, resolveKeyframeStops } from "./keyframes";
import { formatMediaRuleQuery } from "./media-query";

const mapGroupBy = <Item, Key>(
  array: Item[] | Iterable<Item>,
  getKey: (item: Item) => Key
) => {
  const groups = new Map<Key, Item[]>();
  for (const item of array) {
    const key = getKey(item);
    let group = groups.get(key);
    if (group === undefined) {
      group = [];
      groups.set(key, group);
    }
    group.push(item);
  }
  return groups;
};

const getScopeKey = (scopes?: ReadonlyArray<ScopeCondition>): string => {
  if (scopes === undefined || scopes.length === 0) {
    return "";
  }
  return scopes.map(([attribute, value]) => `${attribute}=${value}`).join("&");
};

const getScopePermutations = (
  scopes: ReadonlyArray<ScopeCondition>
): Array<ReadonlyArray<ScopeCondition>> => {
  if (scopes.length <= 1) {
    return [scopes];
  }
  if (scopes.length === 2) {
    return [
      [scopes[0], scopes[1]],
      [scopes[1], scopes[0]],
    ];
  }
  if (scopes.length === 3) {
    const [a, b, c] = scopes;
    return [
      [a, b, c],
      [a, c, b],
      [b, a, c],
      [b, c, a],
      [c, a, b],
      [c, b, a],
    ];
  }
  return [scopes, [...scopes].reverse()];
};

const escapeScopeValue = (value: string) =>
  value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');

const renderScopedRule = ({
  scopes,
  selector,
  style,
  indent,
  transformValue,
}: {
  scopes: ReadonlyArray<ScopeCondition>;
  selector: string;
  style: StyleMap;
  indent: number;
  transformValue?: TransformValue;
}): string => {
  const depth = scopes.length;
  const innerIndent = indent + depth * 2;
  const innerSpaces = " ".repeat(innerIndent);
  const content = generateStyleMap(prefixStyles(style), {
    indent: innerIndent + 2,
    transformValue,
  });
  const block = `${innerSpaces}${selector} {\n${content}\n${innerSpaces}}\n`;
  if (depth === 0) {
    return block;
  }
  return getScopePermutations(scopes)
    .map((orderedScopes) => {
      let wrapped = block;
      for (let index = orderedScopes.length - 1; index >= 0; index -= 1) {
        const [attribute, value] = orderedScopes[index];
        const scopeSpaces = " ".repeat(indent + index * 2);
        const escapedValue = escapeScopeValue(value);
        wrapped = `${scopeSpaces}@scope ([${attribute}="${escapedValue}"]) to ([${attribute}]) {\n${wrapped}${scopeSpaces}}\n`;
      }
      return wrapped;
    })
    .join("");
};

/**
 * Merge styles on every group by breakpoint, selector, and scope condition
 * and convert back to declarations list
 */
const mergeDeclarations = (declarations: Iterable<Declaration>) => {
  const newDeclarations: Declaration[] = [];
  const groups = mapGroupBy(
    declarations,
    (declaration) =>
      `${declaration.breakpoint}\0${declaration.selector}\0${getScopeKey(declaration.scopes)}`
  );
  for (const groupDeclarations of groups.values()) {
    const { breakpoint, selector, scopes, scopeOrder } = groupDeclarations[0];
    const merged = mergeStyles(
      new Map(
        groupDeclarations.map((item) => [item.property, item.value] as const)
      )
    );
    for (const [property, value] of merged) {
      newDeclarations.push({
        breakpoint,
        selector,
        ...(scopes !== undefined ? { scopes } : {}),
        ...(scopeOrder !== undefined ? { scopeOrder } : {}),
        property,
        value,
      });
    }
  }
  return newDeclarations;
};

/**
 * Use CssStyleMap instead to enforce hyphenated properties.
 * @deprecated
 */
export type StyleMap = Map<string, StyleValue>;

export const generateStyleMap = (
  style: StyleMap,
  {
    indent = 0,
    transformValue,
  }: {
    indent?: number;
    transformValue?: TransformValue;
  } = {}
) => {
  const spaces = " ".repeat(indent);
  let lines = "";
  for (const [property, value] of style) {
    const propertyString = hyphenateProperty(property);
    const valueString = toValue(value, transformValue);
    const line = `${spaces}${propertyString}: ${valueString}`;
    lines += lines === "" ? line : `;\n${line}`;
  }
  return lines;
};

export type ScopeCondition = readonly [attribute: string, value: string];

export type Declaration = {
  breakpoint: string;
  selector: string;
  scopes?: ReadonlyArray<ScopeCondition>;
  scopeOrder?: number;
  property: string;
  value: StyleValue;
};

const normalizeDeclaration = <Type extends DeclarationKey>(
  declaration: Type
): Type => ({
  ...declaration,
  property: hyphenateProperty(declaration.property),
});

type DeclarationKey = Omit<Declaration, "value">;

const getDeclarationKey = (declaraionKey: DeclarationKey) => {
  const { breakpoint, selector, scopes, property } = declaraionKey;
  const scopeKey = getScopeKey(scopes);
  return scopeKey === ""
    ? `${breakpoint}:${selector}:${property}`
    : `${breakpoint}:${selector}:${scopeKey}:${property}`;
};

/**
 * Reusable style rule in any nesting rule
 *
 * @mixin name {
 *   \@media breakpoint {
 *     &selector {
 *       property: value
 *     }
 *   }
 * }
 */
export class MixinRule {
  // use map to avoid duplicated properties
  #declarations = new Map<string, Declaration>();
  #dirtyBreakpoints = new Set<string>();
  /*
   * check if breakpoint was updated
   */
  isDirtyBreakpoint(breakpoint: string) {
    return this.#dirtyBreakpoints.has(breakpoint);
  }
  /**
   * reset breakpoints invalidation
   */
  clearBreakpoints() {
    this.#dirtyBreakpoints.clear();
  }
  setDeclaration(declaration: Declaration) {
    // @todo temporary solution until styles are migrated to hyphenated format
    declaration = normalizeDeclaration(declaration);
    this.#declarations.set(getDeclarationKey(declaration), declaration);
    this.#dirtyBreakpoints.add(declaration.breakpoint);
  }
  deleteDeclaration(declaration: DeclarationKey) {
    // @todo temporary solution until styles are migrated to hyphenated format
    declaration = normalizeDeclaration(declaration);
    this.#declarations.delete(getDeclarationKey(declaration));
    this.#dirtyBreakpoints.add(declaration.breakpoint);
  }
  getDeclarations() {
    return this.#declarations.values();
  }
}

/**
 * Universal style rule with nested selectors and media queries support
 * Rules are generated by each media query
 * and heavily cached to avoid complex computation
 *
 * selector {
 *   \@media breakpoint {
 *     &selector {
 *       property: value
 *     }
 *   }
 * }
 */
export class NestingRule {
  #selector: string;
  #descendantSuffix: string;
  #mixinRules = new Map<string, MixinRule>();
  #mixins = new Set<string>();
  // use map to avoid duplicated properties
  #declarations = new Map<string, Declaration>();
  // cached generated rule segments by breakpoint
  #cache = new Map<
    string,
    {
      segments: Array<{
        arity: number;
        scopeOrder: number;
        cssText: string;
      }>;
      indent: number;
      transformValue?: TransformValue;
    }
  >();
  constructor(
    mixinRules: Map<string, MixinRule>,
    selector: string,
    descendantSuffix: string
  ) {
    this.#selector = selector;
    this.#descendantSuffix = descendantSuffix;
    this.#mixinRules = mixinRules;
  }
  getSelector() {
    return this.#selector;
  }
  setSelector(selector: string) {
    this.#selector = selector;
    this.#cache.clear();
  }
  getDescendantSuffix() {
    return this.#descendantSuffix;
  }
  addMixin(mixin: string) {
    this.#mixins.add(mixin);
    this.#cache.clear();
  }
  applyMixins(mixins: string[]) {
    this.#mixins = new Set(mixins);
    this.#cache.clear();
  }
  setDeclaration(declaration: Declaration) {
    // @todo temporary solution until styles are migrated to hyphenated format
    declaration = normalizeDeclaration(declaration);
    this.#declarations.set(getDeclarationKey(declaration), declaration);
    this.#cache.delete(declaration.breakpoint);
  }
  deleteDeclaration(declaration: DeclarationKey) {
    // @todo temporary solution until styles are migrated to hyphenated format
    declaration = normalizeDeclaration(declaration);
    this.#declarations.delete(getDeclarationKey(declaration));
    this.#cache.delete(declaration.breakpoint);
  }
  #getDeclarations() {
    // apply mixins first and then merge added declarations
    const declarations = new Map<string, Declaration>();
    for (const mixin of this.#mixins) {
      const rule = this.#mixinRules.get(mixin);
      if (rule === undefined) {
        continue;
      }
      for (const declaration of rule.getDeclarations()) {
        declarations.set(getDeclarationKey(declaration), declaration);
      }
    }
    for (const declaration of this.#declarations.values()) {
      declarations.set(getDeclarationKey(declaration), declaration);
    }
    return declarations.values();
  }
  getMergedDeclarations() {
    return mergeDeclarations(this.#getDeclarations());
  }
  toRuleSegments({
    breakpoint,
    indent = 0,
    transformValue,
  }: {
    breakpoint: string;
    indent?: number;
    transformValue?: TransformValue;
  }) {
    for (const mixin of this.#mixins) {
      const rule = this.#mixinRules.get(mixin);
      // invalidate cache when mixin is changed
      if (rule?.isDirtyBreakpoint(breakpoint)) {
        this.#cache.delete(breakpoint);
      }
    }

    const cached = this.#cache.get(breakpoint);
    // invalidate cache when indent and value transformer are changed
    if (
      cached &&
      cached.indent === indent &&
      cached.transformValue === transformValue
    ) {
      return cached.segments;
    }
    const groupedStyles = new Map<
      string,
      {
        selector: string;
        scopes: ReadonlyArray<ScopeCondition>;
        scopeOrder: number;
        style: StyleMap;
      }
    >();
    for (const declaration of this.getMergedDeclarations()) {
      // generate declarations only for specified breakpoint
      if (declaration.breakpoint !== breakpoint) {
        continue;
      }
      let nestedSelector = declaration.selector;
      // polyfill :local-link with framework specific logic
      if (nestedSelector === ":local-link") {
        nestedSelector = "[aria-current=page]";
      }
      const scopes = declaration.scopes ?? [];
      const scopeKey = getScopeKey(scopes);
      const isDescendant =
        this.#descendantSuffix.startsWith(" ") ||
        nestedSelector.startsWith(" ");
      // Scoped :root declarations target :scope so site-wide and section-scoped
      // mode attributes both activate custom properties and root styles.
      const effectiveRootSelector =
        scopes.length > 0 && this.#selector === ":root"
          ? ":scope"
          : this.#selector;
      const baseSelector =
        isDescendant && effectiveRootSelector
          ? `:where(${effectiveRootSelector})`
          : effectiveRootSelector;
      const selector = baseSelector + this.#descendantSuffix + nestedSelector;
      const bucketKey = `${scopeKey}\0${selector}`;
      let entry = groupedStyles.get(bucketKey);
      if (entry === undefined) {
        entry = {
          selector,
          scopes,
          scopeOrder: declaration.scopeOrder ?? 0,
          style: new Map(),
        };
        groupedStyles.set(bucketKey, entry);
      }
      entry.style.set(declaration.property, declaration.value);
    }
    // Group by (arity, scopeOrder) so base rules precede single-mode rules,
    // later defined modes beat earlier ones, and combined conditions beat single modes.
    const byScopeBucket = new Map<
      string,
      {
        arity: number;
        scopeOrder: number;
        entries: Array<{
          selector: string;
          scopes: ReadonlyArray<ScopeCondition>;
          style: StyleMap;
        }>;
      }
    >();
    for (const entry of groupedStyles.values()) {
      const bucketId = `${entry.scopes.length}:${entry.scopeOrder}`;
      let bucket = byScopeBucket.get(bucketId);
      if (bucket === undefined) {
        bucket = {
          arity: entry.scopes.length,
          scopeOrder: entry.scopeOrder,
          entries: [],
        };
        byScopeBucket.set(bucketId, bucket);
      }
      bucket.entries.push(entry);
    }
    const segments = Array.from(byScopeBucket.values())
      .sort((a, b) => a.arity - b.arity || a.scopeOrder - b.scopeOrder)
      .map((bucket) => {
        const cssText = bucket.entries
          .sort((left, right) => left.selector.localeCompare(right.selector))
          .map(({ selector, scopes, style }) =>
            renderScopedRule({
              scopes,
              selector,
              style,
              indent,
              transformValue,
            })
          )
          .join("")
          .trimEnd();
        return {
          arity: bucket.arity,
          scopeOrder: bucket.scopeOrder,
          cssText,
        };
      })
      .filter((segment) => segment.cssText !== "");
    this.#cache.set(breakpoint, { segments, indent, transformValue });
    return segments;
  }
  toString({
    breakpoint,
    indent = 0,
    transformValue,
  }: {
    breakpoint: string;
    indent?: number;
    transformValue?: TransformValue;
  }) {
    return this.toRuleSegments({ breakpoint, indent, transformValue })
      .map((segment) => segment.cssText)
      .join("\n");
  }
}

/**
 * Options for media queries.
 * Note: minWidth/maxWidth and condition are mutually exclusive.
 * If condition is set, minWidth and maxWidth must be undefined.
 * If minWidth or maxWidth is set, condition must be undefined.
 */
export type MediaRuleOptions = {
  minWidth?: number;
  maxWidth?: number;
  condition?: string;
  /**
   * Original breakpoint condition preserved for cascade ordering when Canvas
   * simplifies a condition during simulation. Never emitted in generated CSS.
   */
  sortCondition?: string;
  mediaType?: "all" | "not all" | "screen" | "print";
};

export class MediaRule {
  #name: string;
  options: MediaRuleOptions;
  rules: Map<string, PlaintextRule>;
  constructor(name: string, options: MediaRuleOptions = {}) {
    this.#name = name;
    this.options = options;
    this.rules = new Map();
  }
  insertRule(rule: PlaintextRule) {
    this.rules.set(rule.cssText, rule);
    return rule;
  }
  get cssText() {
    return this.toString();
  }
  toString() {
    return this.generateRule({ nestingRules: [] });
  }
  generateRule({
    nestingRules,
    keyframesRules = [],
    transformValue,
  }: {
    nestingRules: NestingRule[];
    keyframesRules?: KeyframesRule[];
    transformValue?: TransformValue;
  }) {
    if (
      this.rules.size === 0 &&
      nestingRules.length === 0 &&
      keyframesRules.length === 0
    ) {
      return "";
    }
    const rules = [];
    for (const rule of this.rules.values()) {
      rules.push(rule.toString());
    }
    for (const rule of keyframesRules) {
      const generatedRule = rule.toString({
        indent: 2,
        transformValue,
      });
      if (generatedRule !== "") {
        rules.push(generatedRule);
      }
    }
    const ruleSegments: Array<{
      arity: number;
      scopeOrder: number;
      cssText: string;
    }> = [];
    for (const rule of nestingRules) {
      for (const segment of rule.toRuleSegments({
        breakpoint: this.#name,
        indent: 2,
        transformValue,
      })) {
        ruleSegments.push(segment);
      }
    }
    ruleSegments.sort(
      (a, b) => a.arity - b.arity || a.scopeOrder - b.scopeOrder
    );
    for (const segment of ruleSegments) {
      rules.push(segment.cssText);
    }
    // avoid rendering empty media queries
    if (rules.length === 0) {
      return "";
    }
    let query = "";
    const { minWidth, maxWidth, condition, mediaType = "all" } = this.options;

    // condition and minWidth/maxWidth are mutually exclusive
    // If condition is set, use it exclusively (minWidth/maxWidth must be undefined)
    if (condition !== undefined) {
      query = formatMediaRuleQuery(condition, mediaType);
    } else {
      // Otherwise use width-based conditions (condition must be undefined)
      query = mediaType;
      if (minWidth !== undefined) {
        query += ` and (min-width: ${minWidth}px)`;
      }
      if (maxWidth !== undefined) {
        query += ` and (max-width: ${maxWidth}px)`;
      }
    }

    return `@media ${query} {\n${rules.join("\n")}\n}`;
  }
}

export class PlaintextRule {
  cssText;
  constructor(cssText: string) {
    this.cssText = cssText;
  }
  toString() {
    return this.cssText;
  }
}

export type FontFaceOptions = {
  fontFamily: string;
  fontStyle?: "normal" | "italic" | "oblique";
  fontWeight?: number | string;
  fontDisplay: "swap" | "auto" | "block" | "fallback" | "optional";
  src: string;
};

export class FontFaceRule {
  #cached: undefined | string;
  #options: FontFaceOptions;
  constructor(options: FontFaceOptions) {
    this.#options = options;
  }
  get cssText() {
    return this.toString();
  }
  toString() {
    if (this.#cached) {
      return this.#cached;
    }
    const decls = [];
    const { fontFamily, fontStyle, fontWeight, fontDisplay, src } =
      this.#options;
    const value = toValue(
      { type: "fontFamily", value: [fontFamily] },
      // Avoids adding a fallback automatically which needs to happen for font family in general but not for font face.
      (value) => value
    );
    decls.push(`font-family: ${value}`);
    decls.push(`font-style: ${fontStyle}`);
    decls.push(`font-weight: ${fontWeight}`);
    decls.push(`font-display: ${fontDisplay}`);
    decls.push(`src: ${src}`);
    this.#cached = `@font-face {\n  ${decls.join("; ")};\n}`;
    return this.#cached;
  }
}

export class KeyframesRule {
  #name: string;
  #value: KeyframesValue;
  constructor(name: string, value: KeyframesValue) {
    this.#name = name;
    this.#value = value;
  }
  toString({
    indent = 0,
    transformValue,
  }: {
    indent?: number;
    transformValue?: TransformValue;
  } = {}) {
    if (
      this.#value.hidden === true ||
      isValidKeyframesName(this.#name) === false
    ) {
      return "";
    }
    const spaces = " ".repeat(indent);
    const stopSpaces = " ".repeat(indent + 2);
    const stops = resolveKeyframeStops(this.#value.value).map(
      ({ offsetLabel, declarations }) => {
        const styleMap: StyleMap = new Map(declarations);
        const content = generateStyleMap(prefixStyles(mergeStyles(styleMap)), {
          indent: indent + 4,
          transformValue,
        });
        if (content === "") {
          return `${stopSpaces}${offsetLabel} {}`;
        }
        return `${stopSpaces}${offsetLabel} {\n${content}\n${stopSpaces}}`;
      }
    );
    if (stops.length === 0) {
      return `${spaces}@keyframes ${this.#name} {}`;
    }
    return `${spaces}@keyframes ${this.#name} {\n${stops.join("\n")}\n${spaces}}`;
  }
}
