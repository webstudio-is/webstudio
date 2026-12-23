import type { Diagnostic } from "@codemirror/lint";
import * as csstree from "css-tree";
import {
  extractKeyframesNameToken,
  extractKeyframeSelectorOffsets,
  getCssSyntaxErrorDetails,
  parseKeyframeStopDeclarations,
  parseValidatedCssStylesheet,
} from "@webstudio-is/css-data";
import {
  getKeyframesName,
  isValidKeyframesName,
  resolveKeyframeStops,
  toKeyframesProperty,
  toValue,
  type KeyframesProperty,
  type KeyframesValue,
  type StyleValue,
} from "@webstudio-is/css-engine";
import { isKeyframesDecl } from "@webstudio-is/project-build/runtime";
import type { StyleDecl } from "@webstudio-is/sdk";
import { mapGroupBy } from "~/shared/shim";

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
      !isKeyframesDecl(declaration) ||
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
  const frames = resolveKeyframeStops(value.value).map(
    ({ offsetLabel, declarations }) => {
      const styles = declarations
        .map(
          ([styleProperty, styleValue]) =>
            `    ${styleProperty}: ${toValue(styleValue)};`
        )
        .join("\n");
      return styles === ""
        ? `  ${offsetLabel} {}`
        : `  ${offsetLabel} {\n${styles}\n  }`;
    }
  );
  if (frames.length === 0) {
    return `${header} {}`;
  }
  return `${header} {\n${frames.join("\n")}\n}`;
};

export const formatKeyframesBlock = (
  keyframes: Iterable<readonly [KeyframesProperty, KeyframesValue]>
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
  source: string
): KeyframesRuleRange[] => {
  if (source.trim() === "") {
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

type ReportError = (from: number, to: number, message: string) => void;

const parseStopBlock = ({
  source,
  block,
  cssVars,
  reportError,
}: {
  source: string;
  block: csstree.Block;
  cssVars: Map<string, string>;
  reportError: ReportError;
}): Record<string, StyleValue> => {
  const blockFrom = block.loc?.start.offset ?? 0;
  const blockTo = block.loc?.end.offset ?? source.length;
  const declarations: csstree.Declaration[] = [];

  for (const child of block.children) {
    const childNode = child as csstree.CssNode;
    if (childNode.type === "Raw" && /^[\s;]*$/.test(childNode.value)) {
      continue;
    }
    const childFrom = childNode.loc?.start.offset ?? blockFrom;
    const childTo = childNode.loc?.end.offset ?? blockTo;
    if (childNode.type !== "Declaration") {
      reportError(
        childFrom,
        childTo,
        "Only property: value declarations are supported in keyframe stops."
      );
      continue;
    }
    // CSS Animations 1 §3 ignores !important in @keyframes; flag it via the
    // existing declaration diagnostic so authored rules are never silently dropped.
    if (
      childNode.important === true ||
      typeof childNode.important === "string"
    ) {
      reportError(
        childFrom,
        childTo,
        `Invalid value for ${childNode.property}.`
      );
      continue;
    }
    declarations.push(childNode);
  }

  let lastInvalidNode: csstree.Declaration | undefined;
  return parseKeyframeStopDeclarations(declarations, cssVars, {
    css: source,
    preserveShorthandVariables: true,
    onError: ({ node, message }) => {
      if (message === undefined) {
        if (lastInvalidNode === node) {
          return;
        }
        lastInvalidNode = node;
      }

      reportError(
        node.loc?.start.offset ?? blockFrom,
        node.loc?.end.offset ?? blockTo,
        message ?? `Invalid value for ${node.property}.`
      );
    },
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

  const result = {
    keyframes,
    diagnostics,
    mentionedProperties,
    overriddenRanges,
    ruleRanges,
  };
  if (source.trim() === "") {
    return { ...result, canDelete: true };
  }

  const reportError: ReportError = (from, to, message) => {
    diagnostics.push({ from, to, severity: "error", message });
  };
  const reportPoint = (rawOffset: number | undefined, message: string) => {
    const offset = Math.max(
      0,
      Math.min(rawOffset ?? source.length, source.length)
    );
    reportError(offset, Math.min(source.length, offset + 1), message);
  };
  const { ast: validatedAst, error: wholeSyntaxError } =
    parseValidatedCssStylesheet(source);

  let ast: csstree.CssNode;
  try {
    ast =
      validatedAst ??
      csstree.parse(source, {
        positions: true,
        onParseError: (error) => reportPoint(error.offset, error.message),
      });
  } catch (error) {
    return {
      ...result,
      diagnostics: [
        {
          from: 0,
          to: source.length,
          severity: "error",
          message: String(error),
        },
      ],
      canDelete: false,
    };
  }
  if (wholeSyntaxError !== undefined && diagnostics.length === 0) {
    reportPoint(wholeSyntaxError.offset, wholeSyntaxError.message);
  }
  if (ast.type !== "StyleSheet") {
    return { ...result, canDelete: false };
  }

  for (const node of ast.children) {
    const from = node.loc?.start.offset ?? 0;
    const to = node.loc?.end.offset ?? source.length;

    if (node.type !== "Atrule" || node.name.toLowerCase() !== "keyframes") {
      reportError(
        from,
        to,
        "Only @keyframes rules are supported in this block."
      );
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
      reportError(from, to, "Expected @keyframes block.");
      continue;
    }

    if (rawName === undefined || property === undefined) {
      reportError(from, headerTo, "Invalid @keyframes name.");
      continue;
    }

    if (!allowGlobalNames) {
      reportError(
        from,
        headerTo,
        "Global @keyframes can only be defined on Global Root."
      );
      continue;
    }

    ruleRanges.push(
      createKeyframesRuleRange(node, rawName, property, source.length)
    );

    if (wholeSyntaxError !== undefined) {
      const ruleSlice = source.slice(from, to);
      const ruleSyntaxError = getCssSyntaxErrorDetails(ruleSlice);
      if (ruleSyntaxError !== undefined) {
        const hasRuleDiagnostic = diagnostics.some(
          (diagnostic) => diagnostic.from >= from && diagnostic.from <= to
        );
        if (hasRuleDiagnostic === false) {
          reportPoint(
            from + (ruleSyntaxError.offset ?? ruleSlice.length),
            ruleSyntaxError.message
          );
        }
        continue;
      }
    }

    // Reject only the rule that produced errors. Earlier diagnostics still block deletion.
    const errorsBeforeRule = diagnostics.length;
    const stylesByOffset = new Map<number, Record<string, StyleValue>>();
    for (const child of node.block.children) {
      const childFrom = child.loc?.start.offset ?? from;
      const childTo = child.loc?.end.offset ?? to;
      if (child.type !== "Rule" || child.block === null) {
        reportError(
          childFrom,
          childTo,
          "Only keyframe stop rules are supported inside @keyframes."
        );
        continue;
      }
      const offsets = extractKeyframeSelectorOffsets(child.prelude);
      if (offsets === undefined) {
        reportError(
          child.prelude?.loc?.start.offset ?? childFrom,
          child.prelude?.loc?.end.offset ?? childTo,
          "Invalid keyframe stop selector. Use from, to, or 0%-100%."
        );
        continue;
      }
      const stopStyles = parseStopBlock({
        source,
        block: child.block,
        cssVars,
        reportError,
      });
      for (const offset of offsets) {
        stylesByOffset.set(offset, {
          ...stylesByOffset.get(offset),
          ...stopStyles,
        });
      }
    }

    if (diagnostics.length !== errorsBeforeRule) {
      continue;
    }

    const parsedValue: KeyframesValue = {
      type: "keyframes",
      value: Array.from(stylesByOffset.entries())
        .sort(([left], [right]) => left - right)
        .map(([offset, styles]) => ({ offset, styles })),
    };

    const previousRange = previousValidRanges.get(property);
    if (previousRange !== undefined) {
      overriddenRanges.push(previousRange);
    }
    previousValidRanges.set(property, { from, to });
    keyframes.set(property, parsedValue);
  }

  return { ...result, canDelete: diagnostics.length === 0 };
};

export const applyPendingKeyframeChanges = (
  batch: {
    deleteProperty: (
      property: KeyframesProperty,
      options?: { stateless?: boolean }
    ) => void;
    setProperty: (
      property: KeyframesProperty,
      options?: { stateless?: boolean }
    ) => (value: KeyframesValue) => void;
  },
  keyframeChanges: ApplyKeyframesChanges,
  options: {
    getAllRootKeyframeNames: () => ReadonlySet<string>;
    renameKeyframe: (oldName: string, newName: string) => boolean;
    resolveDeletions: (properties: KeyframesProperty[]) => KeyframesProperty[];
  }
): {
  applied: Map<KeyframesProperty, KeyframesValue>;
  hasBatchChanges: boolean;
  shouldResync: boolean;
} => {
  const applied = new Map(keyframeChanges.oldKeyframes);
  let hasBatchChanges = false;
  let shouldResync = false;

  const pendingDeletions = new Set<KeyframesProperty>();
  for (const [property] of keyframeChanges.oldKeyframes) {
    if (
      keyframeChanges.canDelete &&
      keyframeChanges.initialParsedKeyframes.has(property) &&
      !keyframeChanges.newKeyframes.has(property) &&
      !keyframeChanges.mentionedProperties.has(property)
    ) {
      pendingDeletions.add(property);
    }
  }

  const pendingWrites = new Map<KeyframesProperty, KeyframesValue>();
  for (const [property, value] of keyframeChanges.newKeyframes) {
    if (isValidKeyframesName(getKeyframesName(property)) === false) {
      continue;
    }
    const previous = keyframeChanges.oldKeyframes.get(property);
    const initialParsed = keyframeChanges.initialParsedKeyframes.get(property);
    const isSameValue =
      initialParsed !== undefined && toValue(initialParsed) === toValue(value);
    if (previous === undefined || !isSameValue) {
      pendingWrites.set(property, value);
    }
  }

  if (pendingDeletions.size > 0) {
    const newProperties = Array.from(pendingWrites.keys()).filter(
      (property) => keyframeChanges.oldKeyframes.has(property) === false
    );
    if (newProperties.length > 0) {
      const allRootKeyframeNames = options.getAllRootKeyframeNames();
      // Pair removed + added global keyframes into project-wide renames only when
      // the target name does not already exist on any breakpoint and a unique
      // removed/added pair shares the exact same stop body.
      const renameTargets = newProperties.filter(
        (property) =>
          allRootKeyframeNames.has(getKeyframesName(property)) === false
      );
      if (renameTargets.length > 0) {
        const removedBySerializedValue = mapGroupBy(
          pendingDeletions,
          (property) =>
            toValue(keyframeChanges.initialParsedKeyframes.get(property)!)
        );
        const addedBySerializedValue = mapGroupBy(renameTargets, (property) =>
          toValue(pendingWrites.get(property)!)
        );
        for (const [serialized, oldList] of removedBySerializedValue) {
          const newList = addedBySerializedValue.get(serialized);
          if (oldList.length !== 1 || newList?.length !== 1) {
            continue;
          }
          const [oldProperty] = oldList;
          const [newProperty] = newList;
          const newValue = pendingWrites.get(newProperty)!;
          pendingDeletions.delete(oldProperty);
          pendingWrites.delete(newProperty);
          if (
            options.renameKeyframe(
              getKeyframesName(oldProperty),
              getKeyframesName(newProperty)
            ) === false
          ) {
            shouldResync = true;
            continue;
          }
          applied.delete(oldProperty);
          applied.set(newProperty, newValue);
        }
      }
    }

    if (pendingDeletions.size > 0) {
      for (const property of options.resolveDeletions(
        Array.from(pendingDeletions)
      )) {
        batch.deleteProperty(property, { stateless: true });
        applied.delete(property);
        hasBatchChanges = true;
      }
    }
  }

  for (const [property, value] of pendingWrites) {
    batch.setProperty(property, { stateless: true })(value);
    applied.set(property, value);
    hasBatchChanges = true;
  }

  return { applied, hasBatchChanges, shouldResync };
};
