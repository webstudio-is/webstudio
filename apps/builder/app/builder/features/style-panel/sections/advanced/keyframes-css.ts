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

const parseStopBlock = (
  source: string,
  block: csstree.Block,
  cssVars: Map<string, string>,
  diagnostics: Diagnostic[]
): Record<string, StyleValue> | undefined => {
  const blockFrom = block.loc?.start.offset ?? 0;
  const blockTo = block.loc?.end.offset ?? source.length;
  let hasErrors = false;
  const declarations: csstree.Declaration[] = [];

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
    // CSS Animations 1 §3 ignores !important in @keyframes; flag it via the
    // existing declaration diagnostic so authored rules are never silently dropped.
    if (
      childNode.important === true ||
      typeof childNode.important === "string"
    ) {
      hasErrors = true;
      diagnostics.push({
        from: childFrom,
        to: childTo,
        severity: "error",
        message: `Invalid value for ${childNode.property}.`,
      });
      continue;
    }
    declarations.push(childNode);
  }

  let lastInvalidNode: csstree.Declaration | undefined;
  const styles = parseKeyframeStopDeclarations(declarations, cssVars, {
    css: source,
    preserveShorthandVariables: true,
    onError: ({ node, message }) => {
      hasErrors = true;
      if (message === undefined) {
        if (lastInvalidNode === node) {
          return;
        }
        lastInvalidNode = node;
      }
      diagnostics.push({
        from: node.loc?.start.offset ?? blockFrom,
        to: node.loc?.end.offset ?? blockTo,
        severity: "error",
        message: message ?? `Invalid value for ${node.property}.`,
      });
    },
  });

  return hasErrors ? undefined : styles;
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

  const { ast: validatedAst, error: wholeSyntaxError } =
    parseValidatedCssStylesheet(source);
  if (wholeSyntaxError !== undefined) {
    canDelete = false;
  }

  let ast: csstree.CssNode;
  let parseErrorCount = 0;
  try {
    if (validatedAst !== undefined) {
      ast = validatedAst;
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
    const stylesByOffset = new Map<number, Record<string, StyleValue>>();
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
      const offsets = extractKeyframeSelectorOffsets(child.prelude);
      if (offsets === undefined) {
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
      const stopStyles = parseStopBlock(
        source,
        child.block,
        cssVars,
        diagnostics
      );
      if (stopStyles === undefined) {
        canDelete = false;
        ruleValid = false;
        continue;
      }
      for (const offset of offsets) {
        stylesByOffset.set(offset, {
          ...stylesByOffset.get(offset),
          ...stopStyles,
        });
      }
    }

    if (!ruleValid) {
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

  return {
    keyframes,
    diagnostics,
    mentionedProperties,
    overriddenRanges,
    ruleRanges,
    canDelete,
  };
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
