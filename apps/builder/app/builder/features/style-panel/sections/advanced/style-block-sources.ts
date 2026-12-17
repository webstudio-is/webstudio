import { parse } from "css-tree";
import {
  getKeyframesCssName,
  isKeyframesProperty,
  toValue,
  type CssProperty,
  type CssStyleMap,
  type KeyframesProperty,
  type KeyframesValue,
} from "@webstudio-is/css-engine";
import type { ComputedStyleDecl } from "~/shared/style-object-model";
import { getAdvancedStyleSource } from "./stores";
import {
  extractKeyframesRuleRanges,
  formatKeyframesBlock,
  parseKeyframesBlock,
  type KeyframesRuleRange,
} from "./keyframes-css";
import { formatStyleBlock } from "~/builder/shared/css-editor/style-block-format";
import { parseBlock } from "~/builder/shared/css-editor/style-block-parse";

export type StyleBlockEditorSource =
  | "local"
  | "keyframes"
  | "cascaded"
  | "preset"
  | "globalVariables"
  | "globalKeyframes";

const sourceTitles: Record<StyleBlockEditorSource, string> = {
  local: "Local",
  keyframes: "Keyframes",
  cascaded: "Cascaded or inherited",
  preset: "Preset",
  globalVariables: "Global variables",
  globalKeyframes: "Global keyframes",
};

export type StyleSourceGroup = {
  source: StyleBlockEditorSource;
  from: number;
  contentFrom: number;
  to: number;
};

export type ProtectedStyleSourceRange = {
  from: number;
  to: number;
  inclusive: boolean;
  protectLeadingNewline: boolean;
};

export type StyleSourcePropertyRange = {
  property: CssProperty;
  source: StyleBlockEditorSource;
  from: number;
  to: number;
  declarationFrom: number;
  declarationTo: number;
};

export const isEditableStyleSource = (source: StyleBlockEditorSource) =>
  source === "local" || source === "keyframes";

const formatDeclarations = (declarations: ComputedStyleDecl[]) =>
  declarations
    .map(
      ({ property, cascadedValue }) => `${property}: ${toValue(cascadedValue)};`
    )
    .join("\n");

export const formatStyleSources = (
  localStyles: CssStyleMap,
  declarations: ComputedStyleDecl[],
  cssVars: Map<string, string>,
  options?: {
    localKeyframes?: ReadonlyMap<KeyframesProperty, KeyframesValue>;
    globalKeyframes?: ReadonlyMap<KeyframesProperty, KeyframesValue>;
  }
) => {
  const local = formatStyleBlock(localStyles, cssVars);
  const groups: Array<{ source: StyleBlockEditorSource; value: string }> = [
    { source: "local", value: local ? `${local};` : "" },
  ];

  if (options?.localKeyframes !== undefined) {
    const ownedKeyframes = formatKeyframesBlock(options.localKeyframes);
    if (ownedKeyframes !== "") {
      groups.push({ source: "keyframes", value: ownedKeyframes });
    }
  }

  for (const source of ["cascaded", "preset", "globalVariables"] as const) {
    const entries = declarations.filter(
      (declaration) =>
        !isKeyframesProperty(declaration.property) &&
        getAdvancedStyleSource(declaration) === source &&
        !localStyles.has(declaration.property)
    );
    if (entries.length > 0) {
      groups.push({
        source,
        value: formatDeclarations(entries),
      });
    }
  }

  if (options?.globalKeyframes !== undefined) {
    const ownedCssNames = new Set<string>();
    for (const [property, value] of options.localKeyframes ?? []) {
      if (value.hidden !== true) {
        ownedCssNames.add(getKeyframesCssName(property, value));
      }
    }
    const nonLocalGlobalKeyframes = new Map<
      KeyframesProperty,
      KeyframesValue
    >();
    for (const [property, value] of options.globalKeyframes) {
      if (
        value.hidden !== true &&
        options.localKeyframes?.has(property) !== true &&
        ownedCssNames.has(getKeyframesCssName(property, value)) === false
      ) {
        nonLocalGlobalKeyframes.set(property, value);
      }
    }
    const formattedGlobalKeyframes = formatKeyframesBlock(
      nonLocalGlobalKeyframes
    );
    if (formattedGlobalKeyframes !== "") {
      groups.push({
        source: "globalKeyframes",
        value: formattedGlobalKeyframes,
      });
    }
  }

  let result = "";
  for (let index = 0; index < groups.length; index += 1) {
    const { source, value } = groups[index];
    const formatted = `/* ${sourceTitles[source]} */\n${value}`;
    if (index === 0) {
      result = formatted;
    } else {
      const previousValue = groups[index - 1].value;
      const separator = previousValue === "" ? "\n" : "\n\n";
      result += `${separator}${formatted}`;
    }
  }
  return result;
};

export const getStyleSourceGroups = (code: string): StyleSourceGroup[] => {
  const groups: StyleSourceGroup[] = [];
  let offset = 0;
  for (const line of code.split("\n")) {
    const source = (
      Object.entries(sourceTitles) as Array<[StyleBlockEditorSource, string]>
    ).find(([, title]) => line === `/* ${title} */`)?.[0];
    if (source !== undefined) {
      const previous = groups.at(-1);
      if (previous !== undefined) {
        previous.to = offset;
      }
      groups.push({
        source,
        from: offset,
        contentFrom: offset + line.length + 1,
        to: code.length,
      });
    }
    offset += line.length + 1;
  }
  return groups;
};

export const getProtectedStyleSourceRanges = (
  groups: StyleSourceGroup[]
): ProtectedStyleSourceRange[] =>
  groups.map((group, index) => {
    const editable = isEditableStyleSource(group.source);
    return {
      from: group.from,
      to: editable ? group.contentFrom : group.to,
      inclusive: !editable,
      protectLeadingNewline: index > 0,
    };
  });

export const getStyleSourcePropertyRanges = (
  code: string
): StyleSourcePropertyRange[] => {
  const ranges: StyleSourcePropertyRange[] = [];
  for (const group of getStyleSourceGroups(code)) {
    if (group.source === "keyframes" || group.source === "globalKeyframes") {
      continue;
    }
    let ast;
    try {
      ast = parse(code.slice(group.contentFrom, group.to), {
        context: "declarationList",
        positions: true,
      });
    } catch {
      continue;
    }
    ast.children.forEach((node) => {
      if (node.type !== "Declaration" || node.loc === null) {
        return;
      }
      const from = group.contentFrom + node.loc.start.offset;
      ranges.push({
        property: node.property as CssProperty,
        source: group.source,
        from,
        to: from + node.property.length,
        declarationFrom: from,
        declarationTo: group.contentFrom + node.loc.end.offset,
      });
    });
  }
  return ranges;
};

const offsetKeyframesRuleRange = (
  range: KeyframesRuleRange,
  offset: number
): KeyframesRuleRange => ({
  ...range,
  from: range.from + offset,
  to: range.to + offset,
  headerFrom: range.headerFrom + offset,
  headerTo: range.headerTo + offset,
  blockFrom: range.blockFrom + offset,
});

export type StyleSourceKeyframesRuleRange = KeyframesRuleRange & {
  source: "keyframes" | "globalKeyframes";
};

export const getStyleSourceKeyframeRanges = (
  code: string,
  options?: {
    allowGlobalNames?: boolean;
    localKeyframeProperties?: ReadonlySet<KeyframesProperty>;
    globalKeyframePropertiesByName?: ReadonlyMap<string, KeyframesProperty>;
    globalIdNamespace?: string;
    sources?: ReadonlyArray<"keyframes" | "globalKeyframes">;
  }
): StyleSourceKeyframesRuleRange[] => {
  const allowedSources = options?.sources ?? ["keyframes"];
  const ranges: StyleSourceKeyframesRuleRange[] = [];
  for (const group of getStyleSourceGroups(code)) {
    if (group.source !== "keyframes" && group.source !== "globalKeyframes") {
      continue;
    }
    if (!allowedSources.includes(group.source)) {
      continue;
    }
    const ruleRanges = extractKeyframesRuleRanges(
      code.slice(group.contentFrom, group.to),
      group.source === "globalKeyframes"
        ? {
            allowGlobalNames: true,
            globalKeyframePropertiesByName:
              options?.globalKeyframePropertiesByName,
            globalIdNamespace: options?.globalIdNamespace,
          }
        : options
    );
    for (const range of ruleRanges) {
      ranges.push({
        ...offsetKeyframesRuleRange(range, group.contentFrom),
        source: group.source,
      });
    }
  }
  return ranges;
};

const shiftParsedBlockOffsets = <
  T extends {
    diagnostics: Array<{ from: number; to: number }>;
    overriddenRanges: Array<{ from: number; to: number }>;
  },
>(
  parsed: T,
  offset: number
): T => ({
  ...parsed,
  diagnostics: parsed.diagnostics.map((diagnostic) => ({
    ...diagnostic,
    from: diagnostic.from + offset,
    to: diagnostic.to + offset,
  })),
  overriddenRanges: parsed.overriddenRanges.map(({ from, to }) => ({
    from: from + offset,
    to: to + offset,
  })),
});

export const parseLocalStyleGroup = (
  code: string,
  cssVars = new Map<string, string>()
) => {
  const group = getStyleSourceGroups(code).find(
    (group) => group.source === "local"
  );
  const parsed = parseBlock(
    group === undefined ? "" : code.slice(group.contentFrom, group.to),
    cssVars
  );
  return shiftParsedBlockOffsets(parsed, group?.contentFrom ?? 0);
};

export const parseKeyframesStyleGroup = (
  code: string,
  options?: {
    cssVars?: Map<string, string>;
    allowGlobalNames?: boolean;
    localKeyframeProperties?: ReadonlySet<KeyframesProperty>;
    globalKeyframePropertiesByName?: ReadonlyMap<string, KeyframesProperty>;
    globalIdNamespace?: string;
  }
) => {
  const group = getStyleSourceGroups(code).find(
    (group) => group.source === "keyframes"
  );
  if (group === undefined) {
    return {
      hasGroup: false,
      ...parseKeyframesBlock("", options),
    };
  }
  const parsed = parseKeyframesBlock(
    code.slice(group.contentFrom, group.to),
    options
  );
  const offset = group.contentFrom;
  return {
    hasGroup: true,
    ...shiftParsedBlockOffsets(parsed, offset),
    ruleRanges: parsed.ruleRanges.map((range) =>
      offsetKeyframesRuleRange(range, offset)
    ),
  };
};
