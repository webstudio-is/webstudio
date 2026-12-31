import {
  parseColor,
  parseCssValue,
  parseLinearGradient,
  type ParsedLinearGradient,
} from "@webstudio-is/css-data";
import {
  toValue,
  type CustomProperty,
  type ShadowValue,
  type StyleValue,
} from "@webstudio-is/css-engine";
import {
  ROOT_INSTANCE_ID,
  type CssVariableType,
  type StyleDecl,
  type StyleManagerData,
  type StyleSource,
  type StyleSourceSelections,
  type StyleSources,
  type Styles,
} from "@webstudio-is/sdk";
import {
  collectCssVariableReferences,
  extractDtcgCompositeAliases,
  extractDtcgTokenAliases,
  extractDtcgTokenPaths,
  getUniqueNameWithSuffix,
  isValidStyleManagerThemeName,
  normalizeDesignTokenImport,
  type ConflictResolution,
  type DtcgCompositeInlineAlias,
  type DtcgCompositePart,
  type DtcgCompositeSubPropertyRef,
} from "@webstudio-is/project-build/runtime";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import {
  designTokenCollisionByResolution,
  resolveTokenConflicts,
} from "~/shared/resolve-token-conflicts";
import type { TokenConflictDialogConflict } from "~/shared/token-conflict-dialog";
import {
  $styleManager,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import { $styleManagerBaseBreakpointId } from "./style-manager-state";
import { isStyleManagerTokenType } from "./token-type-inventory";

const DTCG_FORMAT_SCHEMA_URL =
  "https://www.designtokens.org/schemas/2025.10/format.json";
const DTCG_RESOLVER_SCHEMA_URL =
  "https://www.designtokens.org/schemas/2025.10/resolver.json";

export type DtcgResolverSetInfo = {
  id: string;
  name: string;
  inlineIndex?: number;
};

export type DtcgResolverModifierInfo = {
  name: string;
  contexts: string[];
  defaultContext?: string;
};

export type DtcgImportInspection =
  | {
      kind: "format";
      tokenCount: number;
      error?: string;
    }
  | {
      kind: "resolver";
      name?: string;
      sets: DtcgResolverSetInfo[];
      modifiers: DtcgResolverModifierInfo[];
      missingReferences: string[];
      error?: string;
    }
  | {
      kind: "invalid";
      error: string;
    };

export type DtcgImportSelection = {
  selectedSetIds: string[];
  themeModifierName?: string;
  selectedContexts: string[];
  fixedContexts: Record<string, string>;
  customThemeNames: Record<string, string>;
  setDefaultAsActiveTheme: boolean;
};

export type DtcgPlannedCssVariable = {
  sourceProperty: CustomProperty;
  property: CustomProperty;
  cssValue: string;
  type?: CssVariableType;
  action: "create" | "overwrite" | "skip";
  conflict: boolean;
};

export type DtcgPlannedTheme = {
  contextName: string;
  sourceThemeName: string;
  targetThemeName: string;
  existingThemeId?: string;
  tokenName: string;
  variables: Array<{
    property: CustomProperty;
    cssValue: string;
    type?: CssVariableType;
  }>;
  action: "create" | "overwrite" | "skip";
  conflict: boolean;
  invalidName: boolean;
};

export type DtcgStyleManagerImportPlan = {
  kind: "format" | "resolver";
  baseVariables: DtcgPlannedCssVariable[];
  themes: DtcgPlannedTheme[];
  activeThemeName?: string;
  counts: {
    baseCreate: number;
    baseOverwrite: number;
    baseSkip: number;
    baseConflicts: number;
    themeCreate: number;
    themeOverwrite: number;
    themeSkip: number;
    themeConflicts: number;
  };
  errors: string[];
};

export type DtcgExportScope = "project" | "groups" | "themes";

export type DtcgExportResult = {
  format: "format" | "resolver";
  filename: string;
  document: Record<string, unknown>;
  json: string;
  exportedVariableCount: number;
  exportedThemeCount: number;
  skippedNonVariableCount: number;
  skippedNonRepresentableCount: number;
  validated: boolean;
  validationError?: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && Array.isArray(value) === false;

const escapeJsonPointer = (segment: string) =>
  segment.replaceAll("~", "~0").replaceAll("/", "~1");

const unescapeJsonPointer = (segment: string) =>
  segment.replaceAll("~1", "/").replaceAll("~0", "~");

const resolveJsonPointer = (root: unknown, pointer: string): unknown => {
  if (pointer === "#" || pointer === "") {
    return root;
  }
  if (pointer.startsWith("#/") === false) {
    return undefined;
  }
  let current: unknown = root;
  for (const part of pointer.slice(2).split("/")) {
    if (isRecord(current) === false) {
      return undefined;
    }
    current = current[unescapeJsonPointer(part)];
  }
  return current;
};

const isResolverDocument = (
  document: unknown
): document is Record<string, unknown> & {
  version: "2025.10";
  resolutionOrder: unknown[];
} =>
  isRecord(document) &&
  document.version === "2025.10" &&
  Array.isArray(document.resolutionOrder);

const normalizeExternalRefPath = (pathname: string) =>
  pathname.replace(/^(?:\.\/)+/, "");

const hasUploadedExternalDocument = (
  pathname: string,
  documents: Record<string, unknown>
): boolean => {
  if (documents[pathname] !== undefined) {
    return true;
  }
  const normalized = normalizeExternalRefPath(pathname);
  if (documents[normalized] !== undefined) {
    return true;
  }
  const basename = normalized.split("/").at(-1);
  if (basename !== undefined && basename.length > 0) {
    const matches = Object.entries(documents).filter(([key]) => {
      const normalizedKey = normalizeExternalRefPath(key);
      return (
        normalizedKey === basename || normalizedKey.endsWith(`/${basename}`)
      );
    });
    const uniqueDocs = new Set(matches.map(([, doc]) => doc));
    if (uniqueDocs.size === 1) {
      return true;
    }
  }
  return false;
};

const collectExternalRefs = (
  value: unknown,
  documents: Record<string, unknown>,
  missing: Set<string>
) => {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectExternalRefs(item, documents, missing);
    }
    return;
  }
  if (isRecord(value) === false) {
    return;
  }
  if (typeof value.$ref === "string") {
    const [pathname] = value.$ref.split("#", 2);
    if (
      pathname !== undefined &&
      pathname.length > 0 &&
      hasUploadedExternalDocument(pathname, documents) === false
    ) {
      missing.add(pathname);
    }
  }
  for (const child of Object.values(value)) {
    collectExternalRefs(child, documents, missing);
  }
};

export const inspectDtcgImportSource = ({
  document,
  documents = {},
}: {
  document: unknown;
  documents?: Record<string, unknown>;
}): DtcgImportInspection => {
  if (isRecord(document) === false) {
    return { kind: "invalid", error: "JSON root must be an object." };
  }

  if (isResolverDocument(document)) {
    const sets: DtcgResolverSetInfo[] = [];
    const modifiers: DtcgResolverModifierInfo[] = [];
    const seenSetIds = new Set<string>();
    const seenModifiers = new Set<string>();
    const missing = new Set<string>();

    collectExternalRefs(document, documents, missing);

    for (const [index, entry] of document.resolutionOrder.entries()) {
      if (isRecord(entry) === false) {
        return {
          kind: "resolver",
          sets,
          modifiers,
          missingReferences: Array.from(missing),
          error: "Invalid entry in resolutionOrder.",
        };
      }

      if (typeof entry.$ref === "string") {
        const setMatch = entry.$ref.match(/^#\/sets\/([^/]+)$/);
        if (setMatch !== null) {
          const pointerName = unescapeJsonPointer(setMatch[1]!);
          const displayName =
            typeof entry.name === "string" ? entry.name : pointerName;
          const id = `set:${pointerName}`;
          if (seenSetIds.has(id) === false) {
            seenSetIds.add(id);
            sets.push({ id, name: displayName });
          }
          continue;
        }
        const modifierMatch = entry.$ref.match(/^#\/modifiers\/([^/]+)$/);
        if (modifierMatch !== null) {
          const pointerName = unescapeJsonPointer(modifierMatch[1]!);
          const target = resolveJsonPointer(document, entry.$ref);
          const targetContexts =
            isRecord(target) && isRecord(target.contexts)
              ? target.contexts
              : undefined;
          const overrideContexts = isRecord(entry.contexts)
            ? entry.contexts
            : undefined;
          const mergedContexts =
            targetContexts !== undefined || overrideContexts !== undefined
              ? { ...targetContexts, ...overrideContexts }
              : undefined;
          const name =
            typeof entry.name === "string"
              ? entry.name
              : isRecord(target) && typeof target.name === "string"
                ? target.name
                : pointerName;
          const defaultContext =
            typeof entry.default === "string"
              ? entry.default
              : isRecord(target) && typeof target.default === "string"
                ? target.default
                : undefined;
          if (mergedContexts !== undefined) {
            const contexts = Object.keys(mergedContexts);
            if (seenModifiers.has(name) === false) {
              seenModifiers.add(name);
              modifiers.push({
                name,
                contexts,
                defaultContext,
              });
            }
          }
          continue;
        }
        continue;
      }

      if (entry.type === "set" && typeof entry.name === "string") {
        const id = `inline-set:${index}:${entry.name}`;
        sets.push({ id, name: entry.name, inlineIndex: index });
        continue;
      }

      if (
        entry.type === "modifier" &&
        typeof entry.name === "string" &&
        isRecord(entry.contexts)
      ) {
        if (seenModifiers.has(entry.name) === false) {
          seenModifiers.add(entry.name);
          modifiers.push({
            name: entry.name,
            contexts: Object.keys(entry.contexts),
            defaultContext:
              typeof entry.default === "string" ? entry.default : undefined,
          });
        }
      }
    }

    return {
      kind: "resolver",
      name: typeof document.name === "string" ? document.name : undefined,
      sets,
      modifiers,
      missingReferences: Array.from(missing),
    };
  }

  try {
    const entries = normalizeDesignTokenImport({
      source: { format: "dtcg", document },
      collision: "skip",
    });
    return { kind: "format", tokenCount: entries.length };
  } catch (error) {
    return {
      kind: "invalid",
      error:
        error instanceof Error ? error.message : "Invalid DTCG token document.",
    };
  }
};

export const createDefaultDtcgImportSelection = (
  inspection: DtcgImportInspection
): DtcgImportSelection => {
  if (inspection.kind !== "resolver") {
    return {
      selectedSetIds: [],
      selectedContexts: [],
      fixedContexts: {},
      customThemeNames: {},
      setDefaultAsActiveTheme: false,
    };
  }
  const primaryModifier =
    inspection.modifiers.find((modifier) =>
      /theme|mode|color/i.test(modifier.name)
    ) ?? inspection.modifiers[0];
  const fixedContexts: Record<string, string> = {};
  for (const modifier of inspection.modifiers) {
    if (modifier.name === primaryModifier?.name) {
      continue;
    }
    const fallback = modifier.defaultContext ?? modifier.contexts[0];
    if (fallback !== undefined) {
      fixedContexts[modifier.name] = fallback;
    }
  }
  return {
    selectedSetIds: inspection.sets.map((set) => set.id),
    themeModifierName: primaryModifier?.name,
    selectedContexts: primaryModifier ? [...primaryModifier.contexts] : [],
    fixedContexts,
    customThemeNames: {},
    setDefaultAsActiveTheme: primaryModifier?.defaultContext !== undefined,
  };
};

const getCaseInsensitiveUniqueName = (
  base: string,
  existingLower: Set<string>
) => {
  const lowerBase = base.toLowerCase();
  const uniqueLower = getUniqueNameWithSuffix(lowerBase, existingLower);
  return `${base}${uniqueLower.slice(lowerBase.length)}`;
};

const sanitizeThemeNameSuggestion = (raw: string) =>
  raw
    .trim()
    .replaceAll(/["'\\[\]]/g, "-")
    .replaceAll(/\s+/g, "-")
    .replaceAll(/-+/g, "-")
    .replaceAll(/^-|-$/g, "");

const getExistingRootVariables = ({
  styles,
  styleSourceSelections,
  breakpointId,
}: {
  styles: Styles;
  styleSourceSelections: StyleSourceSelections;
  breakpointId: string;
}): Map<CustomProperty, StyleDecl> => {
  const rootStyleSourceIds = new Set(
    styleSourceSelections.get(ROOT_INSTANCE_ID)?.values ?? []
  );
  const map = new Map<CustomProperty, StyleDecl>();
  for (const decl of styles.values()) {
    if (
      rootStyleSourceIds.has(decl.styleSourceId) &&
      decl.breakpointId === breakpointId &&
      decl.state === undefined &&
      decl.property.startsWith("--")
    ) {
      map.set(decl.property as CustomProperty, decl);
    }
  }
  return map;
};

const getResolutionOrderModifierName = (
  document: Record<string, unknown>,
  entry: Record<string, unknown>
): string | undefined => {
  if (typeof entry.$ref === "string") {
    const modifierMatch = entry.$ref.match(/^#\/modifiers\/([^/]+)$/);
    if (modifierMatch !== null) {
      const pointerName = unescapeJsonPointer(modifierMatch[1]!);
      if (typeof entry.name === "string") {
        return entry.name;
      }
      const target = resolveJsonPointer(document, entry.$ref);
      if (isRecord(target) && typeof target.name === "string") {
        return target.name;
      }
      return pointerName;
    }
    return undefined;
  }
  if (entry.type === "modifier" && typeof entry.name === "string") {
    return entry.name;
  }
  return undefined;
};

const buildFilteredResolver = ({
  document,
  selectedSetIds,
  includedModifiers,
  stopBeforeModifierName,
}: {
  document: Record<string, unknown> & {
    version: "2025.10";
    resolutionOrder: unknown[];
  };
  selectedSetIds: Set<string>;
  includedModifiers: Set<string>;
  stopBeforeModifierName?: string;
}): Record<string, unknown> => {
  const nextOrder: unknown[] = [];
  for (const [index, entry] of document.resolutionOrder.entries()) {
    if (isRecord(entry) === false) {
      continue;
    }
    const modifierName = getResolutionOrderModifierName(document, entry);
    if (
      stopBeforeModifierName !== undefined &&
      modifierName === stopBeforeModifierName
    ) {
      break;
    }
    if (typeof entry.$ref === "string") {
      const setMatch = entry.$ref.match(/^#\/sets\/([^/]+)$/);
      if (setMatch !== null) {
        const name = unescapeJsonPointer(setMatch[1]!);
        if (selectedSetIds.has(`set:${name}`)) {
          nextOrder.push(entry);
        }
        continue;
      }
      if (modifierName !== undefined) {
        if (includedModifiers.has(modifierName)) {
          nextOrder.push(entry);
        }
        continue;
      }
      nextOrder.push(entry);
      continue;
    }
    if (entry.type === "set" && typeof entry.name === "string") {
      if (selectedSetIds.has(`inline-set:${index}:${entry.name}`)) {
        nextOrder.push(entry);
      }
      continue;
    }
    if (modifierName !== undefined) {
      if (includedModifiers.has(modifierName)) {
        nextOrder.push(entry);
      }
    }
  }
  return {
    ...document,
    resolutionOrder: nextOrder,
  };
};

const TYPOGRAPHY_DECOMPOSED_KEYS = [
  "font-family",
  "font-size",
  "font-weight",
  "letter-spacing",
  "line-height",
] as const;

const COMPLEX_BORDER_DECOMPOSED_KEYS = [
  "color",
  "width",
  "dash-array",
  "line-cap",
] as const;

const applyDtcgAliasesToNormalizedEntries = ({
  normalized,
  aliases,
  compositeAliases,
}: {
  normalized: ReturnType<typeof normalizeDesignTokenImport>;
  aliases: ReadonlyMap<string, string>;
  compositeAliases?: {
    decomposed: ReadonlyMap<string, DtcgCompositeSubPropertyRef>;
    inline: ReadonlyMap<string, DtcgCompositeInlineAlias>;
  };
}): ReturnType<typeof normalizeDesignTokenImport> => {
  if (
    aliases.size === 0 &&
    (compositeAliases === undefined ||
      (compositeAliases.decomposed.size === 0 &&
        compositeAliases.inline.size === 0))
  ) {
    return normalized;
  }
  // Map each DTCG token path to its CSS variable output name(s) in this import.
  const entriesByPath = new Map<
    string,
    Array<ReturnType<typeof normalizeDesignTokenImport>[number]>
  >();
  for (const entry of normalized) {
    if (entry.target !== "css-variable") {
      continue;
    }
    const list = entriesByPath.get(entry.path) ?? [];
    list.push(entry);
    entriesByPath.set(entry.path, list);
  }

  const resolveTypedSubPart = (
    part: DtcgCompositePart,
    selfOutputName: string
  ): string => {
    if (part.alias === undefined) {
      return part.literal;
    }
    const targetGroup = entriesByPath.get(part.alias.targetPath);
    if (targetGroup === undefined || targetGroup.length !== 1) {
      return part.literal;
    }
    const targetEntry = targetGroup[0]!;
    if (
      targetEntry.type !== part.alias.expectedType ||
      targetEntry.outputName === selfOutputName
    ) {
      return part.literal;
    }
    return `var(${targetEntry.outputName})`;
  };

  return normalized.map((entry) => {
    if (entry.target !== "css-variable") {
      return entry;
    }
    const sourceGroup = entriesByPath.get(entry.path) ?? [];

    // 1. Direct whole-token alias (`{group.token}` / `$ref`)
    const targetPath = aliases.get(entry.path);
    if (targetPath !== undefined) {
      const targetGroup = entriesByPath.get(targetPath);
      if (targetGroup !== undefined && targetGroup.length > 0) {
        let targetVarName: string | undefined;
        if (sourceGroup.length === 1 && targetGroup.length === 1) {
          targetVarName = targetGroup[0]!.outputName;
        } else if (sourceGroup.length === targetGroup.length) {
          const index = sourceGroup.indexOf(entry);
          if (index !== -1) {
            targetVarName = targetGroup[index]?.outputName;
          }
        }
        if (targetVarName !== undefined && targetVarName !== entry.outputName) {
          const varRef = `var(${targetVarName})`;
          return {
            ...entry,
            cssValue: varRef,
            declarations: entry.declarations.map((declaration) => ({
              ...declaration,
              cssValue: varRef,
            })),
          };
        }
      }
      return entry;
    }

    if (compositeAliases === undefined) {
      return entry;
    }

    // 2. Decomposed composite sub-property alias (typography, complex border)
    if (sourceGroup.length > 1 && compositeAliases.decomposed.size > 0) {
      const index = sourceGroup.indexOf(entry);
      const subKey =
        sourceGroup.length === TYPOGRAPHY_DECOMPOSED_KEYS.length
          ? TYPOGRAPHY_DECOMPOSED_KEYS[index]
          : sourceGroup.length === COMPLEX_BORDER_DECOMPOSED_KEYS.length
            ? COMPLEX_BORDER_DECOMPOSED_KEYS[index]
            : undefined;
      if (subKey !== undefined) {
        const subRef = compositeAliases.decomposed.get(
          `${entry.path}:${subKey}`
        );
        if (subRef !== undefined) {
          const targetGroup = entriesByPath.get(subRef.targetPath);
          const targetEntry =
            targetGroup?.length === 1 ? targetGroup[0] : undefined;
          if (
            targetEntry !== undefined &&
            targetEntry.type === subRef.expectedType &&
            targetEntry.outputName !== entry.outputName
          ) {
            const varRef = `var(${targetEntry.outputName})`;
            return {
              ...entry,
              cssValue: varRef,
              declarations: entry.declarations.map((declaration) => ({
                ...declaration,
                cssValue: varRef,
              })),
            };
          }
        }
      }
      return entry;
    }

    // 3. Single-declaration composite sub-property aliases (border, transition, shadow, gradient)
    const inlineSpec = compositeAliases.inline.get(entry.path);
    if (inlineSpec !== undefined) {
      let nextCssValue: string;
      if (inlineSpec.kind === "border") {
        nextCssValue = `${resolveTypedSubPart(inlineSpec.width, entry.outputName)} ${resolveTypedSubPart(inlineSpec.style, entry.outputName)} ${resolveTypedSubPart(inlineSpec.color, entry.outputName)}`;
      } else if (inlineSpec.kind === "transition") {
        nextCssValue = `${resolveTypedSubPart(inlineSpec.duration, entry.outputName)} ${resolveTypedSubPart(inlineSpec.timingFunction, entry.outputName)} ${resolveTypedSubPart(inlineSpec.delay, entry.outputName)}`;
      } else if (inlineSpec.kind === "shadow") {
        nextCssValue = inlineSpec.layers
          .map((layer) =>
            [
              layer.inset ? "inset" : undefined,
              resolveTypedSubPart(layer.offsetX, entry.outputName),
              resolveTypedSubPart(layer.offsetY, entry.outputName),
              resolveTypedSubPart(layer.blur, entry.outputName),
              resolveTypedSubPart(layer.spread, entry.outputName),
              resolveTypedSubPart(layer.color, entry.outputName),
            ]
              .filter((part) => part !== undefined)
              .join(" ")
          )
          .join(", ");
      } else {
        nextCssValue = `linear-gradient(90deg, ${inlineSpec.stops
          .map(
            (stop) =>
              `${resolveTypedSubPart(stop.color, entry.outputName)} ${stop.positionPercent}%`
          )
          .join(", ")})`;
      }
      return {
        ...entry,
        cssValue: nextCssValue,
        declarations: entry.declarations.map((declaration) => ({
          ...declaration,
          cssValue: nextCssValue,
        })),
      };
    }

    return entry;
  });
};

const rewriteVarReference = (
  cssValue: string,
  replacements: ReadonlyMap<string, string>
): string => {
  if (replacements.size === 0 || cssValue.includes("var(") === false) {
    return cssValue;
  }
  return cssValue.replace(
    /var\(\s*(--[A-Za-z0-9_-]+)\s*(?=[,)])/g,
    (match, propName: string) => {
      const renamed = replacements.get(propName);
      return renamed === undefined ? match : `var(${renamed}`;
    }
  );
};

const isThemeDeltaFromBase = (
  entry: { outputName: string; rawCssValue: string; type?: CssVariableType },
  baseNormalizedMap: ReadonlyMap<
    string,
    { cssValue: string; type?: CssVariableType }
  >
): boolean => {
  const baseEntry = baseNormalizedMap.get(entry.outputName);
  return (
    baseEntry === undefined ||
    baseEntry.cssValue !== entry.rawCssValue ||
    baseEntry.type !== entry.type
  );
};

const selectThemeContextVariables = ({
  resolved,
  baseNormalizedMap,
  varyingThemeProperties,
  renamedBaseVars,
  retainedBaseVars,
}: {
  resolved: ReturnType<typeof normalizeDesignTokenImport>;
  baseNormalizedMap: ReadonlyMap<
    string,
    { cssValue: string; type?: CssVariableType }
  >;
  varyingThemeProperties: ReadonlySet<string>;
  renamedBaseVars: ReadonlyMap<string, string>;
  retainedBaseVars: ReadonlyMap<
    string,
    { cssValue: string; type?: CssVariableType }
  >;
}): DtcgPlannedTheme["variables"] => {
  const cssEntries: Array<{
    outputName: string;
    rawCssValue: string;
    type?: CssVariableType;
  }> = [];
  const includedProperties = new Set<string>();
  const dependentsByProperty = new Map<string, Set<string>>();

  for (const entry of resolved) {
    if (entry.target !== "css-variable") {
      continue;
    }
    const rawCssValue = entry.declarations[0]?.cssValue ?? entry.cssValue;
    const type = isStyleManagerTokenType(entry.type) ? entry.type : undefined;
    const isDelta = isThemeDeltaFromBase(
      { outputName: entry.outputName, rawCssValue, type },
      baseNormalizedMap
    );
    const retainedBase = isDelta
      ? undefined
      : retainedBaseVars.get(entry.outputName);
    const effectiveCssValue = retainedBase?.cssValue ?? rawCssValue;
    const effectiveType = retainedBase !== undefined ? retainedBase.type : type;
    cssEntries.push({
      outputName: entry.outputName,
      rawCssValue: effectiveCssValue,
      type: effectiveType,
    });

    if (varyingThemeProperties.has(entry.outputName)) {
      includedProperties.add(entry.outputName);
    } else if (effectiveCssValue.includes("var(")) {
      for (const referencedProp of collectCssVariableReferences(
        effectiveCssValue
      )) {
        if (referencedProp === entry.outputName) {
          continue;
        }
        let dependents = dependentsByProperty.get(referencedProp);
        if (dependents === undefined) {
          dependents = new Set<string>();
          dependentsByProperty.set(referencedProp, dependents);
        }
        dependents.add(entry.outputName);
      }
    }
  }

  // CSS custom properties resolve var() references on the declaring element
  // before inheriting. Redeclare every property that varies across sibling
  // theme contexts plus any alias (direct, transitive, composite, or fallback)
  // depending on them so scoped `[data-theme="..."]` sections always resolve
  // their own values—even when nested inside another active site/ancestor theme.
  if (includedProperties.size > 0 && dependentsByProperty.size > 0) {
    const queue = Array.from(includedProperties);
    for (let index = 0; index < queue.length; index++) {
      const changedProperty = queue[index]!;
      const dependents = dependentsByProperty.get(changedProperty);
      if (dependents === undefined) {
        continue;
      }
      for (const dependentProperty of dependents) {
        if (includedProperties.has(dependentProperty) === false) {
          includedProperties.add(dependentProperty);
          queue.push(dependentProperty);
        }
      }
    }
  }

  const deltaVars: DtcgPlannedTheme["variables"] = [];
  for (const entry of cssEntries) {
    if (includedProperties.has(entry.outputName) === false) {
      continue;
    }
    const targetProperty = (renamedBaseVars.get(entry.outputName) ??
      entry.outputName) as CustomProperty;
    deltaVars.push({
      property: targetProperty,
      cssValue: rewriteVarReference(entry.rawCssValue, renamedBaseVars),
      type: entry.type,
    });
  }
  return deltaVars;
};

const planRootVariableEntries = ({
  normalized,
  existingRootVars,
  conflictResolution,
}: {
  normalized: ReturnType<typeof normalizeDesignTokenImport>;
  existingRootVars: Map<CustomProperty, StyleDecl>;
  conflictResolution: ConflictResolution;
}): {
  planned: DtcgPlannedCssVariable[];
  renamedBySourceProperty: Map<string, string>;
  retainedBySourceProperty: Map<
    string,
    { cssValue: string; type?: CssVariableType }
  >;
} => {
  const collision = designTokenCollisionByResolution[conflictResolution];
  const occupied = new Set<string>(existingRootVars.keys());
  for (const entry of normalized) {
    if (entry.target === "css-variable") {
      occupied.add(entry.outputName);
    }
  }

  const planned: DtcgPlannedCssVariable[] = [];
  const renamedBySourceProperty = new Map<string, string>();
  const retainedBySourceProperty = new Map<
    string,
    { cssValue: string; type?: CssVariableType }
  >();
  for (const entry of normalized) {
    if (entry.target !== "css-variable") {
      continue;
    }
    const baseName = entry.outputName as CustomProperty;
    const cssValue = entry.declarations[0]?.cssValue ?? entry.cssValue;
    const type = isStyleManagerTokenType(entry.type) ? entry.type : undefined;
    const existing = existingRootVars.get(baseName);
    if (existing === undefined) {
      planned.push({
        sourceProperty: baseName,
        property: baseName,
        cssValue,
        type,
        action: "create",
        conflict: false,
      });
      continue;
    }
    const existingCssValue = toValue(existing.value).trim();
    const sameValue =
      existingCssValue === cssValue.trim() && existing.type === type;
    if (sameValue) {
      planned.push({
        sourceProperty: baseName,
        property: baseName,
        cssValue,
        type,
        action: "skip",
        conflict: false,
      });
      continue;
    }
    if (collision === "rename") {
      const renamed = getUniqueNameWithSuffix(
        baseName,
        occupied
      ) as CustomProperty;
      occupied.add(renamed);
      renamedBySourceProperty.set(baseName, renamed);
      planned.push({
        sourceProperty: baseName,
        property: renamed,
        cssValue,
        type,
        action: "create",
        conflict: true,
      });
      continue;
    }
    if (collision === "skip") {
      retainedBySourceProperty.set(baseName, {
        cssValue: existingCssValue,
        type: existing.type,
      });
    }
    planned.push({
      sourceProperty: baseName,
      property: baseName,
      cssValue,
      type,
      action: collision === "overwrite" ? "overwrite" : "skip",
      conflict: true,
    });
  }
  if (renamedBySourceProperty.size > 0) {
    for (const item of planned) {
      if (item.action === "create") {
        item.cssValue = rewriteVarReference(
          item.cssValue,
          renamedBySourceProperty
        );
      }
    }
  }
  return { planned, renamedBySourceProperty, retainedBySourceProperty };
};

const isMatchingExistingTheme = ({
  existingTokenIds,
  incomingVariables,
  styles,
  breakpointId,
}: {
  existingTokenIds: ReadonlyArray<StyleSource["id"]>;
  incomingVariables: ReadonlyArray<{
    property: CustomProperty;
    cssValue: string;
    type?: CssVariableType;
  }>;
  styles: Styles;
  breakpointId: string;
}) => {
  const existingDecls = collectDeclarationsForStyleSources({
    styleSourceIds: existingTokenIds,
    styles,
    breakpointId,
  });
  if (existingDecls.some((decl) => decl.property.startsWith("--") === false)) {
    return false;
  }
  if (existingDecls.length !== incomingVariables.length) {
    return false;
  }
  const existingByProperty = new Map(
    existingDecls.map((decl) => [decl.property, decl])
  );
  return incomingVariables.every((variable) => {
    const existing = existingByProperty.get(variable.property);
    return (
      existing !== undefined &&
      toValue(existing.value).trim() === variable.cssValue.trim() &&
      existing.type === variable.type
    );
  });
};

export const planDtcgStyleManagerImport = ({
  document,
  documents = {},
  selection,
  styles,
  styleSources,
  styleSourceSelections,
  styleManager,
  breakpointId,
  conflictResolution = "theirs",
}: {
  document: unknown;
  documents?: Record<string, unknown>;
  selection: DtcgImportSelection;
  styles: Styles;
  styleSources: StyleSources;
  styleSourceSelections: StyleSourceSelections;
  styleManager: StyleManagerData;
  breakpointId: string;
  conflictResolution?: ConflictResolution;
}): DtcgStyleManagerImportPlan => {
  const collision = designTokenCollisionByResolution[conflictResolution];
  const existingRootVars = getExistingRootVariables({
    styles,
    styleSourceSelections,
    breakpointId,
  });

  if (isResolverDocument(document) === false) {
    try {
      const rawNormalized = normalizeDesignTokenImport({
        source: { format: "dtcg", document },
        collision,
      });
      const aliases = extractDtcgTokenAliases({ document });
      const compositeAliases = extractDtcgCompositeAliases({ document });
      const normalized = applyDtcgAliasesToNormalizedEntries({
        normalized: rawNormalized,
        aliases,
        compositeAliases,
      });
      const { planned: baseVariables } = planRootVariableEntries({
        normalized,
        existingRootVars,
        conflictResolution,
      });
      return {
        kind: "format",
        baseVariables,
        themes: [],
        counts: {
          baseCreate: baseVariables.filter((item) => item.action === "create")
            .length,
          baseOverwrite: baseVariables.filter(
            (item) => item.action === "overwrite"
          ).length,
          baseSkip: baseVariables.filter((item) => item.action === "skip")
            .length,
          baseConflicts: baseVariables.filter((item) => item.conflict).length,
          themeCreate: 0,
          themeOverwrite: 0,
          themeSkip: 0,
          themeConflicts: 0,
        },
        errors: [],
      };
    } catch (error) {
      return {
        kind: "format",
        baseVariables: [],
        themes: [],
        counts: {
          baseCreate: 0,
          baseOverwrite: 0,
          baseSkip: 0,
          baseConflicts: 0,
          themeCreate: 0,
          themeOverwrite: 0,
          themeSkip: 0,
          themeConflicts: 0,
        },
        errors: [
          error instanceof Error
            ? error.message
            : "Failed to parse DTCG document.",
        ],
      };
    }
  }

  const inspection = inspectDtcgImportSource({ document, documents });
  if (inspection.kind !== "resolver") {
    return {
      kind: "resolver",
      baseVariables: [],
      themes: [],
      counts: {
        baseCreate: 0,
        baseOverwrite: 0,
        baseSkip: 0,
        baseConflicts: 0,
        themeCreate: 0,
        themeOverwrite: 0,
        themeSkip: 0,
        themeConflicts: 0,
      },
      errors: [inspection.error ?? "Invalid DTCG resolver document."],
    };
  }

  const errors: string[] = [];
  if (inspection.missingReferences.length > 0) {
    errors.push(
      `Missing referenced files: ${inspection.missingReferences.join(", ")}`
    );
  }

  const selectedSetIdSet = new Set(selection.selectedSetIds);
  const themeModifier = inspection.modifiers.find(
    (modifier) => modifier.name === selection.themeModifierName
  );
  const fixedModifiers = inspection.modifiers.filter(
    (modifier) => modifier.name !== themeModifier?.name
  );
  const fixedContextMap: Record<string, string> = {};
  for (const modifier of fixedModifiers) {
    const chosen =
      selection.fixedContexts[modifier.name] ??
      modifier.defaultContext ??
      modifier.contexts[0];
    if (chosen !== undefined) {
      fixedContextMap[modifier.name] = chosen;
    }
  }

  // 1. Resolve base `:root` CSS variables from selected sets + fixed modifiers.
  const baseNormalizedMap = new Map<
    string,
    { cssValue: string; type?: CssVariableType }
  >();
  let baseVariables: DtcgPlannedCssVariable[] = [];
  let renamedBaseVars = new Map<string, string>();
  let retainedBaseVars = new Map<
    string,
    { cssValue: string; type?: CssVariableType }
  >();
  let baseResolutionDeferredToContexts = false;
  let baseResolutionError: string | undefined;
  let deferredBaseResolver: Record<string, unknown> | undefined;

  if (
    errors.length === 0 &&
    (selectedSetIdSet.size > 0 || fixedModifiers.length > 0)
  ) {
    const baseResolver = buildFilteredResolver({
      document,
      selectedSetIds: selectedSetIdSet,
      includedModifiers: new Set(fixedModifiers.map((item) => item.name)),
    });
    if (
      Array.isArray(baseResolver.resolutionOrder) &&
      baseResolver.resolutionOrder.length > 0
    ) {
      try {
        const rawNormalized = normalizeDesignTokenImport({
          source: {
            format: "dtcg",
            document: baseResolver,
            contexts: fixedContextMap,
            documents,
          },
          collision,
        });
        const baseAliases = extractDtcgTokenAliases({
          document: baseResolver,
          contexts: fixedContextMap,
          documents,
        });
        const baseCompositeAliases = extractDtcgCompositeAliases({
          document: baseResolver,
          contexts: fixedContextMap,
          documents,
        });
        const normalized = applyDtcgAliasesToNormalizedEntries({
          normalized: rawNormalized,
          aliases: baseAliases,
          compositeAliases: baseCompositeAliases,
        });
        for (const entry of normalized) {
          if (entry.target === "css-variable") {
            baseNormalizedMap.set(entry.outputName, {
              cssValue: entry.declarations[0]?.cssValue ?? entry.cssValue,
              type: isStyleManagerTokenType(entry.type)
                ? entry.type
                : undefined,
            });
          }
        }
        const plannedBase = planRootVariableEntries({
          normalized,
          existingRootVars,
          conflictResolution,
        });
        baseVariables = plannedBase.planned;
        renamedBaseVars = plannedBase.renamedBySourceProperty;
        retainedBaseVars = plannedBase.retainedBySourceProperty;
      } catch (error) {
        // Valid DTCG Resolvers may place a semantic set AFTER the theme modifier
        // in resolutionOrder (referencing tokens defined inside theme contexts).
        // Defer base extraction to context resolution when theme contexts are selected.
        if (
          themeModifier !== undefined &&
          selection.selectedContexts.length > 0
        ) {
          baseResolutionDeferredToContexts = true;
          deferredBaseResolver = baseResolver;
          baseResolutionError =
            error instanceof Error
              ? error.message
              : "Failed to resolve base sets.";
        } else {
          errors.push(
            error instanceof Error
              ? error.message
              : "Failed to resolve base sets."
          );
        }
      }
    }
  }

  // 2. Resolve each selected context of the chosen theme modifier into a Webstudio Theme.
  const themes: DtcgPlannedTheme[] = [];
  const existingThemesByLower = new Map(
    styleManager.themes.map((theme) => [theme.name.trim().toLowerCase(), theme])
  );
  const occupiedThemeNames = new Set(existingThemesByLower.keys());
  const occupiedTokenNames = new Set(
    Array.from(styleSources.values())
      .filter((source) => source.type === "token")
      .map((source) => source.name.trim().toLowerCase())
  );

  let activeThemeName: string | undefined;

  if (errors.length === 0 && themeModifier !== undefined) {
    const contextResolver = buildFilteredResolver({
      document,
      selectedSetIds: selectedSetIdSet,
      includedModifiers: new Set([
        ...fixedModifiers.map((item) => item.name),
        themeModifier.name,
      ]),
    });

    const validSelectedContexts = selection.selectedContexts.filter(
      (contextName) => themeModifier.contexts.includes(contextName)
    );

    const resolvedByContext = new Map<
      string,
      ReturnType<typeof normalizeDesignTokenImport>
    >();
    for (const contextName of validSelectedContexts) {
      try {
        const contexts = {
          ...fixedContextMap,
          [themeModifier.name]: contextName,
        };
        const rawResolved = normalizeDesignTokenImport({
          source: {
            format: "dtcg",
            document: contextResolver,
            contexts,
            documents,
          },
          collision,
        });
        const contextAliases = extractDtcgTokenAliases({
          document: contextResolver,
          contexts,
          documents,
        });
        const contextCompositeAliases = extractDtcgCompositeAliases({
          document: contextResolver,
          contexts,
          documents,
        });
        resolvedByContext.set(
          contextName,
          applyDtcgAliasesToNormalizedEntries({
            normalized: rawResolved,
            aliases: contextAliases,
            compositeAliases: contextCompositeAliases,
          })
        );
      } catch (error) {
        errors.push(
          error instanceof Error
            ? error.message
            : `Failed to resolve context "${contextName}".`
        );
      }
    }

    // If base resolution was deferred (post-modifier set depends on theme tokens),
    // preserve exact source origin: only tokens originating from selected non-theme
    // sets/fixed modifiers belong in `:root` base. Tokens defined exclusively inside
    // the theme modifier stay in theme bundles even when multiple contexts share values.
    if (baseResolutionDeferredToContexts && errors.length === 0) {
      if (resolvedByContext.size === 0) {
        if (baseResolutionError !== undefined) {
          errors.push(baseResolutionError);
        }
      } else {
        const nonThemeTokenPaths =
          deferredBaseResolver !== undefined
            ? extractDtcgTokenPaths({
                document: deferredBaseResolver,
                contexts: fixedContextMap,
                documents,
              })
            : new Set<string>();

        const combinedBaseEntries: ReturnType<
          typeof normalizeDesignTokenImport
        > = [];
        const baseOutputNames = new Set<string>();

        // 2a. Resolve any pre-modifier sets/fixed modifiers standalone first so
        // pre-modifier base tokens retain their exact `:root` defaults even when
        // every selected theme context overrides them.
        const preModifierResolver = buildFilteredResolver({
          document,
          selectedSetIds: selectedSetIdSet,
          includedModifiers: new Set(fixedModifiers.map((item) => item.name)),
          stopBeforeModifierName: themeModifier.name,
        });
        if (
          Array.isArray(preModifierResolver.resolutionOrder) &&
          preModifierResolver.resolutionOrder.length > 0
        ) {
          try {
            const preFixedContexts: Record<string, string> = {};
            for (const entry of preModifierResolver.resolutionOrder) {
              if (isRecord(entry) === false) {
                continue;
              }
              const modName = getResolutionOrderModifierName(document, entry);
              if (
                modName !== undefined &&
                fixedContextMap[modName] !== undefined
              ) {
                preFixedContexts[modName] = fixedContextMap[modName]!;
              }
            }
            const rawPre = normalizeDesignTokenImport({
              source: {
                format: "dtcg",
                document: preModifierResolver,
                contexts: preFixedContexts,
                documents,
              },
              collision,
            });
            const preAliases = extractDtcgTokenAliases({
              document: preModifierResolver,
              contexts: preFixedContexts,
              documents,
            });
            const preCompositeAliases = extractDtcgCompositeAliases({
              document: preModifierResolver,
              contexts: preFixedContexts,
              documents,
            });
            const resolvedPre = applyDtcgAliasesToNormalizedEntries({
              normalized: rawPre,
              aliases: preAliases,
              compositeAliases: preCompositeAliases,
            });
            for (const entry of resolvedPre) {
              if (entry.target !== "css-variable") {
                continue;
              }
              combinedBaseEntries.push(entry);
              baseOutputNames.add(entry.outputName);
              baseNormalizedMap.set(entry.outputName, {
                cssValue: entry.declarations[0]?.cssValue ?? entry.cssValue,
                type: isStyleManagerTokenType(entry.type)
                  ? entry.type
                  : undefined,
              });
            }
          } catch {
            // Fall through to post-modifier origin extraction below.
          }
        }

        // 2b. Promote non-theme (post-modifier) tokens whose aliased/resolved CSS
        // value is invariant across all selected contexts (including single-context
        // selection) into `:root` base. Theme-only tokens are never promoted.
        const baselineContext =
          themeModifier.defaultContext !== undefined &&
          resolvedByContext.has(themeModifier.defaultContext)
            ? themeModifier.defaultContext
            : validSelectedContexts[0]!;
        const baselineEntries = resolvedByContext.get(baselineContext) ?? [];
        for (const entry of baselineEntries) {
          if (
            entry.target !== "css-variable" ||
            baseOutputNames.has(entry.outputName) ||
            nonThemeTokenPaths.has(entry.path) === false
          ) {
            continue;
          }
          const baselineCssValue =
            entry.declarations[0]?.cssValue ?? entry.cssValue;
          const baselineType = isStyleManagerTokenType(entry.type)
            ? entry.type
            : undefined;
          const invariantAcrossSelectedContexts =
            resolvedByContext.size === 1 ||
            Array.from(resolvedByContext.values()).every((contextEntries) => {
              const match = contextEntries.find(
                (candidate) =>
                  candidate.target === "css-variable" &&
                  candidate.outputName === entry.outputName
              );
              if (match === undefined) {
                return false;
              }
              const matchCssValue =
                match.declarations[0]?.cssValue ?? match.cssValue;
              const matchType = isStyleManagerTokenType(match.type)
                ? match.type
                : undefined;
              return (
                matchCssValue === baselineCssValue && matchType === baselineType
              );
            });
          if (invariantAcrossSelectedContexts) {
            combinedBaseEntries.push(entry);
            baseOutputNames.add(entry.outputName);
            baseNormalizedMap.set(entry.outputName, {
              cssValue: baselineCssValue,
              type: baselineType,
            });
          }
        }
        const plannedBase = planRootVariableEntries({
          normalized: combinedBaseEntries,
          existingRootVars,
          conflictResolution,
        });
        baseVariables = plannedBase.planned;
        renamedBaseVars = plannedBase.renamedBySourceProperty;
        retainedBaseVars = plannedBase.retainedBySourceProperty;
      }
    }

    const varyingThemeProperties = new Set<string>();
    for (const contextName of validSelectedContexts) {
      for (const entry of resolvedByContext.get(contextName) ?? []) {
        if (entry.target !== "css-variable") {
          continue;
        }
        const rawCssValue = entry.declarations[0]?.cssValue ?? entry.cssValue;
        const type = isStyleManagerTokenType(entry.type)
          ? entry.type
          : undefined;
        if (
          isThemeDeltaFromBase(
            { outputName: entry.outputName, rawCssValue, type },
            baseNormalizedMap
          )
        ) {
          varyingThemeProperties.add(entry.outputName);
        }
      }
    }

    for (const contextName of validSelectedContexts) {
      const rawName = (
        selection.customThemeNames[contextName] ?? contextName
      ).trim();
      const suggested = isValidStyleManagerThemeName(rawName)
        ? rawName
        : sanitizeThemeNameSuggestion(rawName);
      const effectiveName = rawName.length > 0 ? rawName : suggested;
      const invalidName = isValidStyleManagerThemeName(effectiveName) === false;

      const resolved = resolvedByContext.get(contextName) ?? [];
      const contextVariables = selectThemeContextVariables({
        resolved,
        baseNormalizedMap,
        varyingThemeProperties,
        renamedBaseVars,
        retainedBaseVars,
      });

      const existingTheme = existingThemesByLower.get(
        effectiveName.toLowerCase()
      );
      let targetThemeName = effectiveName;
      let action: "create" | "overwrite" | "skip" = "create";
      let conflict = false;

      if (existingTheme !== undefined) {
        const sameTheme = isMatchingExistingTheme({
          existingTokenIds: existingTheme.tokenIds,
          incomingVariables: contextVariables,
          styles,
          breakpointId,
        });
        if (sameTheme) {
          action = "skip";
          conflict = false;
        } else {
          conflict = true;
          if (collision === "skip") {
            action = "skip";
          } else if (collision === "overwrite") {
            action = "overwrite";
          } else {
            targetThemeName = getCaseInsensitiveUniqueName(
              effectiveName,
              occupiedThemeNames
            );
            occupiedThemeNames.add(targetThemeName.toLowerCase());
            action = "create";
          }
        }
      } else if (occupiedThemeNames.has(effectiveName.toLowerCase())) {
        targetThemeName = getCaseInsensitiveUniqueName(
          effectiveName,
          occupiedThemeNames
        );
        occupiedThemeNames.add(targetThemeName.toLowerCase());
      } else {
        occupiedThemeNames.add(effectiveName.toLowerCase());
      }

      const baseTokenName = `theme-${targetThemeName}`;
      const tokenName = occupiedTokenNames.has(baseTokenName.toLowerCase())
        ? getCaseInsensitiveUniqueName(baseTokenName, occupiedTokenNames)
        : baseTokenName;
      occupiedTokenNames.add(tokenName.toLowerCase());

      if (
        selection.setDefaultAsActiveTheme &&
        themeModifier.defaultContext === contextName &&
        (action !== "skip" || conflict === false)
      ) {
        activeThemeName = targetThemeName;
      }

      themes.push({
        contextName,
        sourceThemeName: effectiveName,
        targetThemeName,
        existingThemeId: existingTheme?.id,
        tokenName,
        variables: contextVariables,
        action,
        conflict,
        invalidName,
      });
    }
  }

  if (themes.some((theme) => theme.invalidName)) {
    errors.push("One or more theme names are not valid data-theme values.");
  }

  return {
    kind: "resolver",
    baseVariables,
    themes,
    activeThemeName,
    counts: {
      baseCreate: baseVariables.filter((item) => item.action === "create")
        .length,
      baseOverwrite: baseVariables.filter((item) => item.action === "overwrite")
        .length,
      baseSkip: baseVariables.filter((item) => item.action === "skip").length,
      baseConflicts: baseVariables.filter((item) => item.conflict).length,
      themeCreate: themes.filter((item) => item.action === "create").length,
      themeOverwrite: themes.filter((item) => item.action === "overwrite")
        .length,
      themeSkip: themes.filter((item) => item.action === "skip").length,
      themeConflicts: themes.filter((item) => item.conflict).length,
    },
    errors,
  };
};

export const getDtcgStyleManagerImportConflicts = (
  plan: DtcgStyleManagerImportPlan
): TokenConflictDialogConflict[] => {
  const seen = new Set<string>();
  const conflicts: TokenConflictDialogConflict[] = [];
  for (const variable of plan.baseVariables) {
    if (variable.conflict && seen.has(variable.sourceProperty) === false) {
      seen.add(variable.sourceProperty);
      conflicts.push({ tokenName: variable.sourceProperty });
    }
  }
  for (const theme of plan.themes) {
    if (theme.conflict && seen.has(theme.sourceThemeName) === false) {
      seen.add(theme.sourceThemeName);
      conflicts.push({ tokenName: theme.sourceThemeName });
    }
  }
  return conflicts;
};

export type DtcgStyleManagerImportResult =
  | { cancelled: true; appliedBaseVars: 0; appliedThemes: 0 }
  | {
      cancelled: false;
      resolution: ConflictResolution;
      appliedBaseVars: number;
      appliedThemes: number;
    };

export const importDtcgStyleManager = async ({
  document,
  documents = {},
  selection,
  breakpointId = $styleManagerBaseBreakpointId.get(),
}: {
  document: unknown;
  documents?: Record<string, unknown>;
  selection: DtcgImportSelection;
  breakpointId?: string;
}): Promise<DtcgStyleManagerImportResult> => {
  const initialPlan = planDtcgStyleManagerImport({
    document,
    documents,
    selection,
    styles: $styles.get(),
    styleSources: $styleSources.get(),
    styleSourceSelections: $styleSourceSelections.get(),
    styleManager: $styleManager.get(),
    breakpointId,
    conflictResolution: "ours",
  });
  if (initialPlan.errors.length > 0) {
    return { cancelled: true, appliedBaseVars: 0, appliedThemes: 0 };
  }

  const conflicts = getDtcgStyleManagerImportConflicts(initialPlan);
  const resolution = await resolveTokenConflicts(conflicts);
  if (resolution === "cancel") {
    return { cancelled: true, appliedBaseVars: 0, appliedThemes: 0 };
  }

  const finalPlan = planDtcgStyleManagerImport({
    document,
    documents,
    selection,
    styles: $styles.get(),
    styleSources: $styleSources.get(),
    styleSourceSelections: $styleSourceSelections.get(),
    styleManager: $styleManager.get(),
    breakpointId,
    conflictResolution: resolution,
  });
  if (finalPlan.errors.length > 0) {
    return { cancelled: true, appliedBaseVars: 0, appliedThemes: 0 };
  }

  const applied = executeDtcgStyleManagerImport(finalPlan, breakpointId);
  return { cancelled: false, resolution, ...applied };
};

const toImportedCssVariableValue = (cssValue: string): StyleValue | string => {
  const varMatch = cssValue.trim().match(/^var\(\s*--([A-Za-z0-9_-]+)\s*\)$/);
  if (varMatch !== null) {
    return { type: "var", value: varMatch[1]! };
  }
  return cssValue;
};

export const executeDtcgStyleManagerImport = (
  plan: DtcgStyleManagerImportPlan,
  breakpointId: string = $styleManagerBaseBreakpointId.get()
): { appliedBaseVars: number; appliedThemes: number } => {
  if (plan.errors.length > 0) {
    return { appliedBaseVars: 0, appliedThemes: 0 };
  }

  let appliedBaseVars = 0;
  let appliedThemes = 0;

  const varsToDefine = plan.baseVariables.filter(
    (entry) => entry.action !== "skip"
  );
  if (varsToDefine.length > 0) {
    const vars: Record<string, StyleValue | string> = {};
    const types: Record<string, CssVariableType | null> = {};
    let shouldOverwrite = false;
    for (const entry of varsToDefine) {
      vars[entry.property] = toImportedCssVariableValue(entry.cssValue);
      if (entry.type !== undefined) {
        types[entry.property] = entry.type;
      } else if (entry.action === "overwrite") {
        types[entry.property] = null;
      }
      if (entry.action === "overwrite") {
        shouldOverwrite = true;
      }
    }
    executeRuntimeMutation({
      id: "cssVariables.define",
      input: {
        vars,
        ...(Object.keys(types).length > 0 ? { types } : {}),
        overwrite: shouldOverwrite,
        breakpoint: breakpointId,
      },
    });
    appliedBaseVars = varsToDefine.length;
  }

  let activeThemeIdToSet: string | undefined;

  for (const themePlan of plan.themes) {
    if (themePlan.invalidName) {
      continue;
    }
    if (themePlan.action === "skip") {
      if (
        themePlan.conflict === false &&
        themePlan.existingThemeId !== undefined &&
        plan.activeThemeName === themePlan.targetThemeName
      ) {
        activeThemeIdToSet = themePlan.existingThemeId;
      }
      continue;
    }

    const declarations = themePlan.variables.map((variable) => ({
      property: variable.property,
      value: toImportedCssVariableValue(variable.cssValue),
      breakpoint: breakpointId,
      ...(variable.type !== undefined
        ? { type: variable.type }
        : themePlan.action === "overwrite"
          ? { type: null }
          : {}),
    }));

    if (
      themePlan.action === "overwrite" &&
      themePlan.existingThemeId !== undefined
    ) {
      const currentStyleManager = $styleManager.get();
      const existingTheme = currentStyleManager.themes.find(
        (candidate) => candidate.id === themePlan.existingThemeId
      );
      const lastTokenId = existingTheme?.tokenIds.at(-1);
      const isLastTokenShared =
        lastTokenId !== undefined &&
        (currentStyleManager.themes.some(
          (other) =>
            other.id !== existingTheme?.id &&
            other.tokenIds.includes(lastTokenId)
        ) ||
          Array.from($styleSourceSelections.get().values()).some((selection) =>
            selection.values.includes(lastTokenId)
          ));
      if (lastTokenId !== undefined && isLastTokenShared === false) {
        if (declarations.length > 0) {
          executeRuntimeMutation({
            id: "designTokens.updateStyles",
            input: {
              designTokenId: lastTokenId,
              updates: declarations,
            },
          });
        }
      } else if (declarations.length > 0) {
        const currentOccupiedTokenNames = new Set(
          Array.from($styleSources.get().values())
            .filter((source) => source.type === "token")
            .map((source) => source.name.trim().toLowerCase())
        );
        const overrideTokenName = currentOccupiedTokenNames.has(
          themePlan.tokenName.toLowerCase()
        )
          ? getCaseInsensitiveUniqueName(
              themePlan.tokenName,
              currentOccupiedTokenNames
            )
          : themePlan.tokenName;
        const tokenMutation = executeRuntimeMutation({
          id: "designTokens.create",
          input: {
            tokens: [{ name: overrideTokenName, declarations }],
          },
        });
        const newTokenId = tokenMutation?.result.tokenIds[0];
        if (typeof newTokenId === "string") {
          executeRuntimeMutation({
            id: "styleManager.updateTheme",
            input: {
              themeId: themePlan.existingThemeId,
              tokenIds: [...(existingTheme?.tokenIds ?? []), newTokenId],
            },
          });
        }
      }
      if (plan.activeThemeName === themePlan.targetThemeName) {
        activeThemeIdToSet = themePlan.existingThemeId;
      }
      appliedThemes += 1;
      continue;
    }

    let tokenIds: string[] = [];
    if (declarations.length > 0) {
      const tokenMutation = executeRuntimeMutation({
        id: "designTokens.create",
        input: {
          tokens: [{ name: themePlan.tokenName, declarations }],
        },
      });
      const newTokenId = tokenMutation?.result.tokenIds[0];
      if (typeof newTokenId === "string") {
        tokenIds = [newTokenId];
      }
    }

    const themeMutation = executeRuntimeMutation({
      id: "styleManager.createTheme",
      input: {
        name: themePlan.targetThemeName,
        tokenIds,
      },
    });
    if (
      plan.activeThemeName === themePlan.targetThemeName &&
      themeMutation?.result.themeId !== undefined
    ) {
      activeThemeIdToSet = themeMutation.result.themeId;
    }
    appliedThemes += 1;
  }

  if (activeThemeIdToSet !== undefined) {
    executeRuntimeMutation({
      id: "styleManager.setActiveTheme",
      input: { themeId: activeThemeIdToSet },
    });
  }

  return { appliedBaseVars, appliedThemes };
};

const toDtcgTokenKey = (property: CustomProperty): string =>
  property
    .slice(2)
    .replaceAll(/[${}.]/g, "-")
    .trim() || "token";

const DTCG_COLOR_SPACES = new Set([
  "srgb",
  "srgb-linear",
  "hsl",
  "hwb",
  "lab",
  "lch",
  "oklab",
  "oklch",
  "display-p3",
  "a98-rgb",
  "prophoto-rgb",
  "rec2020",
  "xyz-d65",
  "xyz-d50",
]);

const DTCG_FONT_WEIGHT_KEYWORDS = new Set([
  "thin",
  "hairline",
  "extra-light",
  "ultra-light",
  "light",
  "normal",
  "regular",
  "book",
  "medium",
  "semi-bold",
  "demi-bold",
  "bold",
  "extra-bold",
  "ultra-bold",
  "black",
  "heavy",
  "extra-black",
  "ultra-black",
]);

const DTCG_STROKE_STYLE_KEYWORDS = new Set([
  "solid",
  "dashed",
  "dotted",
  "double",
  "groove",
  "ridge",
  "outset",
  "inset",
]);

/**
 * Pending product decision (B1): untyped CSS variables (`StyleDecl.type === undefined`)
 * currently export their raw CSS value with `$type` omitted. Exact DTCG 2025.10
 * validation runs on the exact emitted document and reports missing `$type` until
 * this policy is finalized.
 */
const UNTYPED_DTCG_EXPORT_POLICY = "omit-type" as const;

const serializeUntypedDtcgVariable = (
  value: StyleValue,
  alias: string | undefined
): { representable: true; value: unknown } => {
  void UNTYPED_DTCG_EXPORT_POLICY;
  return { representable: true, value: alias ?? toValue(value) };
};

const resolveAliasKey = (
  value: StyleValue,
  exportedKeysByVar: ReadonlyMap<CustomProperty, string>,
  exportedTypesByVar?: ReadonlyMap<CustomProperty, CssVariableType | undefined>,
  expectedType?: CssVariableType
): string | undefined => {
  let referencedProp: CustomProperty | undefined;
  if (value.type === "var") {
    referencedProp = `--${value.value}` as CustomProperty;
  } else if (value.type === "unparsed") {
    const varMatch = value.value
      .trim()
      .match(/^var\(\s*(--[A-Za-z0-9_-]+)\s*\)$/);
    if (varMatch !== null) {
      referencedProp = varMatch[1] as CustomProperty;
    }
  }
  if (referencedProp === undefined) {
    return undefined;
  }
  const key = exportedKeysByVar.get(referencedProp);
  if (key === undefined) {
    return undefined;
  }
  if (
    expectedType !== undefined &&
    exportedTypesByVar !== undefined &&
    exportedTypesByVar.get(referencedProp) !== expectedType
  ) {
    return undefined;
  }
  return `{${key}}`;
};

const toDtcgColorObject = (
  value: StyleValue,
  exportedKeysByVar?: ReadonlyMap<CustomProperty, string>,
  exportedTypesByVar?: ReadonlyMap<CustomProperty, CssVariableType | undefined>
): Record<string, unknown> | string | undefined => {
  if (exportedKeysByVar !== undefined) {
    const alias = resolveAliasKey(
      value,
      exportedKeysByVar,
      exportedTypesByVar,
      "color"
    );
    if (alias !== undefined) {
      return alias;
    }
  }
  if (value.type === "rgb") {
    const components = [value.r / 255, value.g / 255, value.b / 255].map(
      (channel) => Number(channel.toFixed(4))
    );
    return {
      colorSpace: "srgb",
      components,
      ...(value.alpha < 1 ? { alpha: Number(value.alpha.toFixed(4)) } : {}),
    };
  }
  if (value.type === "color") {
    const colorSpaceMap: Record<string, string> = {
      p3: "display-p3",
      a98rgb: "a98-rgb",
      prophoto: "prophoto-rgb",
    };
    const dtcgSpace = colorSpaceMap[value.colorSpace] ?? value.colorSpace;
    if (
      DTCG_COLOR_SPACES.has(dtcgSpace) &&
      (value.alpha === undefined || typeof value.alpha === "number")
    ) {
      const components = value.components.map((channel) =>
        typeof channel === "number" ? Number(channel.toFixed(4)) : "none"
      );
      const alpha = typeof value.alpha === "number" ? value.alpha : 1;
      return {
        colorSpace: dtcgSpace,
        components,
        ...(alpha < 1 ? { alpha: Number(alpha.toFixed(4)) } : {}),
      };
    }
  }
  const text = toValue(value).trim();
  if (text.length === 0) {
    return undefined;
  }
  const parsed = parseColor(text);
  if (parsed !== undefined && parsed.type === "color") {
    return toDtcgColorObject(parsed);
  }
  return undefined;
};

const toDtcgDimensionObject = (
  value: StyleValue,
  exportedKeysByVar?: ReadonlyMap<CustomProperty, string>,
  exportedTypesByVar?: ReadonlyMap<CustomProperty, CssVariableType | undefined>,
  allowUnitlessZero = false
): { value: number; unit: "px" | "rem" } | string | undefined => {
  if (exportedKeysByVar !== undefined) {
    const alias = resolveAliasKey(
      value,
      exportedKeysByVar,
      exportedTypesByVar,
      "dimension"
    );
    if (alias !== undefined) {
      return alias;
    }
  }
  const candidate =
    value.type === "unit"
      ? value
      : parseCssValue("margin-top", toValue(value).trim());
  if (candidate.type !== "unit") {
    return undefined;
  }
  if (candidate.unit === "px" || candidate.unit === "rem") {
    return { value: candidate.value, unit: candidate.unit };
  }
  if (
    allowUnitlessZero &&
    candidate.unit === "number" &&
    candidate.value === 0
  ) {
    return { value: 0, unit: "px" };
  }
  return undefined;
};

const toDtcgDurationObject = (
  value: StyleValue,
  exportedKeysByVar?: ReadonlyMap<CustomProperty, string>,
  exportedTypesByVar?: ReadonlyMap<CustomProperty, CssVariableType | undefined>
): { value: number; unit: "ms" | "s" } | string | undefined => {
  if (exportedKeysByVar !== undefined) {
    const alias = resolveAliasKey(
      value,
      exportedKeysByVar,
      exportedTypesByVar,
      "duration"
    );
    if (alias !== undefined) {
      return alias;
    }
  }
  let candidate: StyleValue = value;
  if (candidate.type !== "unit") {
    const parsed = parseCssValue("transition-duration", toValue(value).trim());
    candidate =
      parsed.type === "layers" && parsed.value.length === 1
        ? parsed.value[0]!
        : parsed;
  }
  if (
    candidate.type === "unit" &&
    (candidate.unit === "ms" || candidate.unit === "s")
  ) {
    return { value: candidate.value, unit: candidate.unit };
  }
  return undefined;
};

const toDtcgCubicBezierValue = (
  value: StyleValue,
  exportedKeysByVar?: ReadonlyMap<CustomProperty, string>,
  exportedTypesByVar?: ReadonlyMap<CustomProperty, CssVariableType | undefined>
): [number, number, number, number] | string | undefined => {
  if (exportedKeysByVar !== undefined) {
    const alias = resolveAliasKey(
      value,
      exportedKeysByVar,
      exportedTypesByVar,
      "cubicBezier"
    );
    if (alias !== undefined) {
      return alias;
    }
  }
  let fnValue: StyleValue = value;
  if (fnValue.type !== "function") {
    const parsed = parseCssValue(
      "transition-timing-function",
      toValue(value).trim()
    );
    fnValue =
      parsed.type === "layers" && parsed.value.length === 1
        ? parsed.value[0]!
        : parsed;
  }
  if (
    fnValue.type === "function" &&
    fnValue.name.toLowerCase() === "cubic-bezier"
  ) {
    const parts = toValue(fnValue.args)
      .split(",")
      .map((part) => Number(part.trim()));
    if (
      parts.length === 4 &&
      parts.every((num) => Number.isFinite(num)) &&
      parts[0]! >= 0 &&
      parts[0]! <= 1 &&
      parts[2]! >= 0 &&
      parts[2]! <= 1
    ) {
      return parts as [number, number, number, number];
    }
  }
  return undefined;
};

const splitCssTopLevelTokens = (cssText: string): string[] => {
  const tokens: string[] = [];
  let current = "";
  let depth = 0;
  let quote: string | undefined;
  for (let index = 0; index < cssText.length; index += 1) {
    const char = cssText[index]!;
    if (quote !== undefined) {
      current += char;
      if (char === quote && cssText[index - 1] !== "\\") {
        quote = undefined;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === "(") {
      depth += 1;
      current += char;
      continue;
    }
    if (char === ")") {
      depth = Math.max(0, depth - 1);
      current += char;
      continue;
    }
    if (/\s/.test(char) && depth === 0) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += char;
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
};

const splitCssTopLevelCommas = (cssText: string): string[] => {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  let quote: string | undefined;
  for (let index = 0; index < cssText.length; index += 1) {
    const char = cssText[index]!;
    if (quote !== undefined) {
      current += char;
      if (char === quote && cssText[index - 1] !== "\\") {
        quote = undefined;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === "(") {
      depth += 1;
      current += char;
      continue;
    }
    if (char === ")") {
      depth = Math.max(0, depth - 1);
      current += char;
      continue;
    }
    if (char === "," && depth === 0) {
      if (current.trim().length > 0) {
        parts.push(current.trim());
      }
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim().length > 0) {
    parts.push(current.trim());
  }
  return parts;
};

const parseShadowLayerFromTokens = (
  layerText: string,
  exportedKeysByVar: ReadonlyMap<CustomProperty, string>,
  exportedTypesByVar: ReadonlyMap<CustomProperty, CssVariableType | undefined>
): Record<string, unknown> | undefined => {
  const tokens = splitCssTopLevelTokens(layerText.trim());
  if (tokens.length < 3 || tokens.length > 6) {
    return undefined;
  }
  let inset = false;
  const dimensions: Array<{ value: number; unit: "px" | "rem" } | string> = [];
  let color: Record<string, unknown> | string | undefined;
  for (const token of tokens) {
    if (token === "inset" && inset === false) {
      inset = true;
      continue;
    }
    const dim = toDtcgDimensionObject(
      { type: "unparsed", value: token },
      exportedKeysByVar,
      exportedTypesByVar,
      true
    );
    if (dim !== undefined && dimensions.length < 4) {
      dimensions.push(dim);
      continue;
    }
    if (color === undefined) {
      const col = toDtcgColorObject(
        { type: "unparsed", value: token },
        exportedKeysByVar,
        exportedTypesByVar
      );
      if (col !== undefined) {
        color = col;
        continue;
      }
    }
    return undefined;
  }
  if (color === undefined || dimensions.length < 2) {
    return undefined;
  }
  return {
    color,
    offsetX: dimensions[0]!,
    offsetY: dimensions[1]!,
    blur: dimensions[2] ?? { value: 0, unit: "px" },
    spread: dimensions[3] ?? { value: 0, unit: "px" },
    ...(inset ? { inset: true } : {}),
  };
};

const toDtcgShadowValue = (
  value: StyleValue,
  exportedKeysByVar: ReadonlyMap<CustomProperty, string>,
  exportedTypesByVar: ReadonlyMap<CustomProperty, CssVariableType | undefined>
): Record<string, unknown> | Array<Record<string, unknown>> | undefined => {
  let layers: ShadowValue[] = [];
  if (value.type === "shadow") {
    layers = [value];
  } else if (
    value.type === "layers" &&
    value.value.length > 0 &&
    value.value.every((layer) => layer.type === "shadow")
  ) {
    layers = value.value;
  } else {
    const rawText = toValue(value).trim();
    const parsed = parseCssValue("box-shadow", rawText);
    if (
      parsed.type === "layers" &&
      parsed.value.length > 0 &&
      parsed.value.every((layer) => layer.type === "shadow")
    ) {
      layers = parsed.value;
    } else {
      // Fallback parser for box-shadow strings containing `var(--...)` aliases.
      const rawLayers = splitCssTopLevelCommas(rawText);
      if (rawLayers.length === 0) {
        return undefined;
      }
      const parsedLayers: Array<Record<string, unknown>> = [];
      for (const rawLayer of rawLayers) {
        const serialized = parseShadowLayerFromTokens(
          rawLayer,
          exportedKeysByVar,
          exportedTypesByVar
        );
        if (serialized === undefined) {
          return undefined;
        }
        parsedLayers.push(serialized);
      }
      return parsedLayers.length === 1 ? parsedLayers[0]! : parsedLayers;
    }
  }

  const serializedLayers: Array<Record<string, unknown>> = [];
  for (const layer of layers) {
    if (layer.color === undefined) {
      return undefined;
    }
    const color = toDtcgColorObject(
      layer.color,
      exportedKeysByVar,
      exportedTypesByVar
    );
    const offsetX = toDtcgDimensionObject(
      layer.offsetX,
      exportedKeysByVar,
      exportedTypesByVar,
      true
    );
    const offsetY = toDtcgDimensionObject(
      layer.offsetY,
      exportedKeysByVar,
      exportedTypesByVar,
      true
    );
    const blur =
      layer.blur === undefined
        ? { value: 0, unit: "px" as const }
        : toDtcgDimensionObject(
            layer.blur,
            exportedKeysByVar,
            exportedTypesByVar,
            true
          );
    const spread =
      layer.spread === undefined
        ? { value: 0, unit: "px" as const }
        : toDtcgDimensionObject(
            layer.spread,
            exportedKeysByVar,
            exportedTypesByVar,
            true
          );
    if (
      color === undefined ||
      offsetX === undefined ||
      offsetY === undefined ||
      blur === undefined ||
      spread === undefined
    ) {
      return undefined;
    }
    serializedLayers.push({
      color,
      offsetX,
      offsetY,
      blur,
      spread,
      ...(layer.position === "inset" ? { inset: true } : {}),
    });
  }

  return serializedLayers.length === 1
    ? serializedLayers[0]!
    : serializedLayers;
};

const toDtcgBorderValue = (
  value: StyleValue,
  exportedKeysByVar: ReadonlyMap<CustomProperty, string>,
  exportedTypesByVar: ReadonlyMap<CustomProperty, CssVariableType | undefined>
): Record<string, unknown> | undefined => {
  const parts = splitCssTopLevelTokens(toValue(value).trim());
  if (parts.length !== 3) {
    return undefined;
  }
  let width: ReturnType<typeof toDtcgDimensionObject>;
  let style: string | undefined;
  let color: ReturnType<typeof toDtcgColorObject>;
  for (const part of parts) {
    if (style === undefined) {
      if (DTCG_STROKE_STYLE_KEYWORDS.has(part)) {
        style = part;
        continue;
      }
      const styleAlias = resolveAliasKey(
        { type: "unparsed", value: part },
        exportedKeysByVar,
        exportedTypesByVar,
        "strokeStyle"
      );
      if (styleAlias !== undefined) {
        style = styleAlias;
        continue;
      }
    }
    if (width === undefined) {
      const candidateWidth = toDtcgDimensionObject(
        { type: "unparsed", value: part },
        exportedKeysByVar,
        exportedTypesByVar,
        true
      );
      if (candidateWidth !== undefined) {
        width = candidateWidth;
        continue;
      }
    }
    if (color === undefined) {
      const candidateColor = toDtcgColorObject(
        { type: "unparsed", value: part },
        exportedKeysByVar,
        exportedTypesByVar
      );
      if (candidateColor !== undefined) {
        color = candidateColor;
        continue;
      }
    }
    return undefined;
  }
  if (width === undefined || style === undefined || color === undefined) {
    return undefined;
  }
  return { color, width, style };
};

const toDtcgTransitionValue = (
  value: StyleValue,
  exportedKeysByVar: ReadonlyMap<CustomProperty, string>,
  exportedTypesByVar: ReadonlyMap<CustomProperty, CssVariableType | undefined>
): Record<string, unknown> | undefined => {
  const parts = splitCssTopLevelTokens(toValue(value).trim());
  if (parts.length < 2 || parts.length > 3) {
    return undefined;
  }
  const durations: Array<{ value: number; unit: "ms" | "s" } | string> = [];
  let timingFunction: [number, number, number, number] | string | undefined;
  for (const part of parts) {
    const dur = toDtcgDurationObject(
      { type: "unparsed", value: part },
      exportedKeysByVar,
      exportedTypesByVar
    );
    if (dur !== undefined) {
      durations.push(dur);
      continue;
    }
    if (timingFunction === undefined) {
      const bezier = toDtcgCubicBezierValue(
        { type: "unparsed", value: part },
        exportedKeysByVar,
        exportedTypesByVar
      );
      if (bezier !== undefined) {
        timingFunction = bezier;
        continue;
      }
    }
    return undefined;
  }
  if (durations.length === 0 || timingFunction === undefined) {
    return undefined;
  }
  return {
    duration: durations[0]!,
    delay: durations[1] ?? { value: 0, unit: "ms" },
    timingFunction,
  };
};

const isCanonicalHorizontalGradientDirection = (
  parsed: ParsedLinearGradient
): boolean => {
  if (parsed.sideOrCorner !== undefined) {
    return parsed.sideOrCorner.value.trim().toLowerCase() === "to right";
  }
  if (parsed.angle !== undefined) {
    if (parsed.angle.type !== "unit") {
      return false;
    }
    if (parsed.angle.unit === "deg") {
      return ((parsed.angle.value % 360) + 360) % 360 === 90;
    }
    if (parsed.angle.unit === "turn") {
      return ((parsed.angle.value % 1) + 1) % 1 === 0.25;
    }
    if (parsed.angle.unit === "grad") {
      return ((parsed.angle.value % 400) + 400) % 400 === 100;
    }
    return false;
  }
  // Omitted CSS linear-gradient direction defaults to 180deg (to bottom), not 90deg.
  return false;
};

const toDtcgGradientValue = (
  value: StyleValue,
  exportedKeysByVar: ReadonlyMap<CustomProperty, string>,
  exportedTypesByVar: ReadonlyMap<CustomProperty, CssVariableType | undefined>
):
  | Array<{ color: Record<string, unknown> | string; position: number }>
  | undefined => {
  const parsed = parseLinearGradient(toValue(value).trim());
  if (
    parsed === undefined ||
    parsed.repeating ||
    parsed.stops.length === 0 ||
    isCanonicalHorizontalGradientDirection(parsed) === false
  ) {
    return undefined;
  }
  const stops: Array<{
    color: Record<string, unknown> | string;
    position: number;
  }> = [];
  for (const stop of parsed.stops) {
    if (stop.color === undefined || stop.hint !== undefined) {
      return undefined;
    }
    const color = toDtcgColorObject(
      stop.color,
      exportedKeysByVar,
      exportedTypesByVar
    );
    if (
      color === undefined ||
      stop.position === undefined ||
      stop.position.type !== "unit" ||
      stop.position.unit !== "%"
    ) {
      return undefined;
    }
    const normalizedPosition = Number((stop.position.value / 100).toFixed(4));
    if (normalizedPosition < 0 || normalizedPosition > 1) {
      return undefined;
    }
    stops.push({ color, position: normalizedPosition });
  }
  return stops;
};

const toDtcgTokenValue = (
  value: StyleValue,
  type: CssVariableType | undefined,
  exportedKeysByVar: ReadonlyMap<CustomProperty, string>,
  exportedTypesByVar: ReadonlyMap<CustomProperty, CssVariableType | undefined>
): { representable: true; value: unknown } | { representable: false } => {
  const alias = resolveAliasKey(
    value,
    exportedKeysByVar,
    exportedTypesByVar,
    type
  );
  if (type === undefined) {
    return serializeUntypedDtcgVariable(value, alias);
  }
  if (alias !== undefined) {
    return { representable: true, value: alias };
  }
  if (type === "color") {
    const color = toDtcgColorObject(
      value,
      exportedKeysByVar,
      exportedTypesByVar
    );
    return color !== undefined
      ? { representable: true, value: color }
      : { representable: false };
  }
  if (type === "dimension") {
    const dimension = toDtcgDimensionObject(
      value,
      exportedKeysByVar,
      exportedTypesByVar
    );
    return dimension !== undefined
      ? { representable: true, value: dimension }
      : { representable: false };
  }
  if (type === "duration") {
    const duration = toDtcgDurationObject(
      value,
      exportedKeysByVar,
      exportedTypesByVar
    );
    return duration !== undefined
      ? { representable: true, value: duration }
      : { representable: false };
  }
  if (type === "number") {
    if (value.type === "unit" && value.unit === "number") {
      return { representable: true, value: value.value };
    }
    const numeric = Number(toValue(value).trim());
    if (toValue(value).trim().length > 0 && Number.isFinite(numeric)) {
      return { representable: true, value: numeric };
    }
    return { representable: false };
  }
  if (type === "fontFamily") {
    const familyValue =
      value.type === "fontFamily"
        ? value
        : parseCssValue("font-family", toValue(value).trim());
    if (familyValue.type === "fontFamily" && familyValue.value.length > 0) {
      return {
        representable: true,
        value:
          familyValue.value.length === 1
            ? familyValue.value[0]!
            : familyValue.value,
      };
    }
    return { representable: false };
  }
  if (type === "fontWeight") {
    const text = toValue(value).trim();
    const numeric = Number(text);
    if (Number.isInteger(numeric) && numeric >= 1 && numeric <= 1000) {
      return { representable: true, value: numeric };
    }
    if (DTCG_FONT_WEIGHT_KEYWORDS.has(text)) {
      return { representable: true, value: text };
    }
    return { representable: false };
  }
  if (type === "cubicBezier") {
    const bezier = toDtcgCubicBezierValue(
      value,
      exportedKeysByVar,
      exportedTypesByVar
    );
    return bezier !== undefined
      ? { representable: true, value: bezier }
      : { representable: false };
  }
  if (type === "strokeStyle") {
    const text = toValue(value).trim();
    return DTCG_STROKE_STYLE_KEYWORDS.has(text)
      ? { representable: true, value: text }
      : { representable: false };
  }
  if (type === "shadow") {
    const shadow = toDtcgShadowValue(
      value,
      exportedKeysByVar,
      exportedTypesByVar
    );
    return shadow !== undefined
      ? { representable: true, value: shadow }
      : { representable: false };
  }
  if (type === "border") {
    const border = toDtcgBorderValue(
      value,
      exportedKeysByVar,
      exportedTypesByVar
    );
    return border !== undefined
      ? { representable: true, value: border }
      : { representable: false };
  }
  if (type === "transition") {
    const transition = toDtcgTransitionValue(
      value,
      exportedKeysByVar,
      exportedTypesByVar
    );
    return transition !== undefined
      ? { representable: true, value: transition }
      : { representable: false };
  }
  if (type === "gradient") {
    const gradient = toDtcgGradientValue(
      value,
      exportedKeysByVar,
      exportedTypesByVar
    );
    return gradient !== undefined
      ? { representable: true, value: gradient }
      : { representable: false };
  }
  // `typography` composite requires 5 fields not representable losslessly in a single CSS variable.
  return { representable: false };
};

const buildDtcgTokenDocument = (
  declarations: ReadonlyArray<StyleDecl>,
  includeSchema: boolean,
  fallbackExportedKeysByVar?: ReadonlyMap<CustomProperty, string>,
  fallbackExportedTypesByVar?: ReadonlyMap<
    CustomProperty,
    CssVariableType | undefined
  >
): {
  document: Record<string, unknown>;
  exportedKeysByVar: Map<CustomProperty, string>;
  exportedTypesByVar: Map<CustomProperty, CssVariableType | undefined>;
  exportedCount: number;
  skippedNonVariableCount: number;
  skippedNonRepresentableCount: number;
} => {
  const variableDecls: StyleDecl[] = [];
  let skippedNonVariableCount = 0;

  for (const decl of declarations) {
    if (decl.property.startsWith("--") === false) {
      skippedNonVariableCount += 1;
      continue;
    }
    variableDecls.push(decl);
  }

  // Pass 1: Deduplicate flattened keys so colliding properties never overwrite each other.
  const exportedKeysByVar = new Map<CustomProperty, string>();
  const exportedTypesByVar = new Map<
    CustomProperty,
    CssVariableType | undefined
  >();
  const usedKeys = new Set<string>();
  for (const decl of variableDecls) {
    const property = decl.property as CustomProperty;
    exportedTypesByVar.set(property, decl.type);
    const inheritedKey = fallbackExportedKeysByVar?.get(property);
    if (inheritedKey !== undefined && usedKeys.has(inheritedKey) === false) {
      usedKeys.add(inheritedKey);
      exportedKeysByVar.set(property, inheritedKey);
      continue;
    }
    const baseKey = toDtcgTokenKey(property);
    let candidate = baseKey;
    let suffix = 2;
    while (usedKeys.has(candidate)) {
      candidate = `${baseKey}-${suffix}`;
      suffix += 1;
    }
    usedKeys.add(candidate);
    exportedKeysByVar.set(property, candidate);
  }

  const aliasLookup = new Map<CustomProperty, string>(
    fallbackExportedKeysByVar
  );
  const typeLookup = new Map<CustomProperty, CssVariableType | undefined>(
    fallbackExportedTypesByVar
  );
  for (const [property, key] of exportedKeysByVar) {
    aliasLookup.set(property, key);
  }
  for (const [property, varType] of exportedTypesByVar) {
    typeLookup.set(property, varType);
  }

  // Pass 2: Iterate to fixed point so variables aliasing omitted non-representable
  // variables never emit dangling `{alias}` references.
  let survivingDecls = [...variableDecls];
  let serializedByProperty = new Map<CustomProperty, unknown>();
  let changed = true;
  while (changed) {
    changed = false;
    const nextSurviving: StyleDecl[] = [];
    const nextSerialized = new Map<CustomProperty, unknown>();
    for (const decl of survivingDecls) {
      const property = decl.property as CustomProperty;
      const serialized = toDtcgTokenValue(
        decl.value,
        decl.type,
        aliasLookup,
        typeLookup
      );
      if (serialized.representable === false) {
        exportedKeysByVar.delete(property);
        exportedTypesByVar.delete(property);
        if (fallbackExportedKeysByVar?.has(property)) {
          aliasLookup.set(property, fallbackExportedKeysByVar.get(property)!);
          typeLookup.set(property, fallbackExportedTypesByVar?.get(property));
        } else {
          aliasLookup.delete(property);
          typeLookup.delete(property);
        }
        changed = true;
        continue;
      }
      nextSurviving.push(decl);
      nextSerialized.set(property, serialized.value);
    }
    survivingDecls = nextSurviving;
    serializedByProperty = nextSerialized;
  }

  const document: Record<string, unknown> = includeSchema
    ? { $schema: DTCG_FORMAT_SCHEMA_URL }
    : {};
  const skippedNonRepresentableCount =
    variableDecls.length - survivingDecls.length;

  for (const decl of survivingDecls) {
    const property = decl.property as CustomProperty;
    const key = exportedKeysByVar.get(property)!;
    const tokenEntry: Record<string, unknown> = {
      $value: serializedByProperty.get(property),
      ...(decl.type !== undefined ? { $type: decl.type } : {}),
    };
    document[key] = tokenEntry;
  }

  return {
    document,
    exportedKeysByVar,
    exportedTypesByVar,
    exportedCount: survivingDecls.length,
    skippedNonVariableCount,
    skippedNonRepresentableCount,
  };
};

const collectDeclarationsForStyleSources = ({
  styleSourceIds,
  styles,
  breakpointId,
}: {
  styleSourceIds: ReadonlyArray<StyleSource["id"]>;
  styles: Styles;
  breakpointId: string;
}): StyleDecl[] => {
  const byProperty = new Map<string, StyleDecl>();
  const sourceIdSet = new Set(styleSourceIds);
  // Respect source order so later tokens in a theme override earlier ones.
  for (const sourceId of styleSourceIds) {
    for (const decl of styles.values()) {
      if (
        decl.styleSourceId === sourceId &&
        sourceIdSet.has(decl.styleSourceId) &&
        decl.breakpointId === breakpointId &&
        decl.state === undefined
      ) {
        byProperty.set(decl.property, decl);
      }
    }
  }
  return Array.from(byProperty.values());
};

const validateDtcgExportDocument = ({
  format,
  document,
  themeNames,
  baseTokenCount = 0,
  themeTokenCounts,
}: {
  format: "format" | "resolver";
  document: Record<string, unknown>;
  themeNames: string[];
  baseTokenCount?: number;
  themeTokenCounts?: ReadonlyMap<string, number>;
}): { validated: boolean; validationError?: string } => {
  try {
    if (format === "resolver") {
      if (
        document.version !== "2025.10" ||
        Array.isArray(document.resolutionOrder) === false
      ) {
        return {
          validated: false,
          validationError:
            "Resolver missing version 2025.10 or resolutionOrder.",
        };
      }
      if (themeNames.length >= 2) {
        for (const themeName of themeNames) {
          const contextTokenCount =
            baseTokenCount + (themeTokenCounts?.get(themeName) ?? 0);
          if (contextTokenCount === 0) {
            continue;
          }
          normalizeDesignTokenImport(
            {
              source: {
                format: "dtcg",
                document,
                contexts: { theme: themeName },
              },
              collision: "skip",
            },
            { requireDtcgType: true }
          );
        }
        return { validated: true };
      }
      const singleTotal =
        baseTokenCount +
        (themeNames[0] !== undefined
          ? (themeTokenCounts?.get(themeNames[0]) ?? 0)
          : 0);
      if (singleTotal > 0) {
        normalizeDesignTokenImport(
          {
            source: {
              format: "dtcg",
              document,
            },
            collision: "skip",
          },
          { requireDtcgType: true }
        );
      }
      return { validated: true };
    }

    if (baseTokenCount > 0) {
      normalizeDesignTokenImport(
        {
          source: { format: "dtcg", document },
          collision: "skip",
        },
        { requireDtcgType: true }
      );
    }
    return { validated: true };
  } catch (error) {
    return {
      validated: false,
      validationError:
        error instanceof Error ? error.message : "DTCG validation failed.",
    };
  }
};

export const exportStyleManagerToDtcg = ({
  scope,
  groupIds = [],
  themeIds = [],
  styles = $styles.get(),
  styleSources = $styleSources.get(),
  styleSourceSelections = $styleSourceSelections.get(),
  styleManager = $styleManager.get(),
  breakpointId = $styleManagerBaseBreakpointId.get(),
}: {
  scope: DtcgExportScope;
  groupIds?: string[];
  themeIds?: string[];
  styles?: Styles;
  styleSources?: StyleSources;
  styleSourceSelections?: StyleSourceSelections;
  styleManager?: StyleManagerData;
  breakpointId?: string;
}): DtcgExportResult => {
  if (scope === "groups") {
    const selectedGroups = styleManager.groups.filter((group) =>
      groupIds.includes(group.id)
    );
    const tokenIds = Array.from(
      new Set(
        selectedGroups.flatMap((group) =>
          group.tokenIds.filter((id) => styleSources.get(id)?.type === "token")
        )
      )
    );
    const decls = collectDeclarationsForStyleSources({
      styleSourceIds: tokenIds,
      styles,
      breakpointId,
    });
    const built = buildDtcgTokenDocument(decls, true);
    const validation = validateDtcgExportDocument({
      format: "format",
      document: built.document,
      themeNames: [],
      baseTokenCount: built.exportedCount,
    });
    const filename =
      selectedGroups.length === 1
        ? `${sanitizeThemeNameSuggestion(selectedGroups[0]!.name) || "group"}.tokens.json`
        : "groups.tokens.json";
    return {
      format: "format",
      filename,
      document: built.document,
      json: JSON.stringify(built.document, null, 2),
      exportedVariableCount: built.exportedCount,
      exportedThemeCount: 0,
      skippedNonVariableCount: built.skippedNonVariableCount,
      skippedNonRepresentableCount: built.skippedNonRepresentableCount,
      ...validation,
    };
  }

  if (scope === "themes") {
    const selectedThemes = styleManager.themes.filter((theme) =>
      themeIds.includes(theme.id)
    );
    if (selectedThemes.length <= 1) {
      const theme = selectedThemes[0];
      const decls =
        theme === undefined
          ? []
          : collectDeclarationsForStyleSources({
              styleSourceIds: theme.tokenIds,
              styles,
              breakpointId,
            });
      const built = buildDtcgTokenDocument(decls, true);
      const validation = validateDtcgExportDocument({
        format: "format",
        document: built.document,
        themeNames: [],
        baseTokenCount: built.exportedCount,
      });
      const filename =
        theme !== undefined ? `${theme.name}.tokens.json` : "theme.tokens.json";
      return {
        format: "format",
        filename,
        document: built.document,
        json: JSON.stringify(built.document, null, 2),
        exportedVariableCount: built.exportedCount,
        exportedThemeCount: selectedThemes.length,
        skippedNonVariableCount: built.skippedNonVariableCount,
        skippedNonRepresentableCount: built.skippedNonRepresentableCount,
        ...validation,
      };
    }

    // Multiple themes -> DTCG 2025.10 Resolver with standard inline token sources.
    const contexts: Record<string, Array<Record<string, unknown>>> = {};
    const themeTokenCounts = new Map<string, number>();
    let totalVars = 0;
    let totalSkipped = 0;
    let totalNonRepresentable = 0;

    for (const theme of selectedThemes) {
      const decls = collectDeclarationsForStyleSources({
        styleSourceIds: theme.tokenIds,
        styles,
        breakpointId,
      });
      const built = buildDtcgTokenDocument(decls, false);
      contexts[theme.name] = [built.document];
      themeTokenCounts.set(theme.name, built.exportedCount);
      totalVars += built.exportedCount;
      totalSkipped += built.skippedNonVariableCount;
      totalNonRepresentable += built.skippedNonRepresentableCount;
    }

    const activeTheme = selectedThemes.find(
      (theme) => theme.id === styleManager.activeThemeId
    );
    const resolverDoc: Record<string, unknown> = {
      $schema: DTCG_RESOLVER_SCHEMA_URL,
      version: "2025.10",
      modifiers: {
        theme: {
          contexts,
          ...(activeTheme !== undefined ? { default: activeTheme.name } : {}),
        },
      },
      resolutionOrder: [{ $ref: "#/modifiers/theme" }],
    };
    const validation = validateDtcgExportDocument({
      format: "resolver",
      document: resolverDoc,
      themeNames: selectedThemes.map((theme) => theme.name),
      baseTokenCount: 0,
      themeTokenCounts,
    });

    return {
      format: "resolver",
      filename: "themes.resolver.json",
      document: resolverDoc,
      json: JSON.stringify(resolverDoc, null, 2),
      exportedVariableCount: totalVars,
      exportedThemeCount: selectedThemes.length,
      skippedNonVariableCount: totalSkipped,
      skippedNonRepresentableCount: totalNonRepresentable,
      ...validation,
    };
  }

  // Scope: "project" -> base :root CSS variables + all Themes.
  const rootStyleSourceIds =
    styleSourceSelections.get(ROOT_INSTANCE_ID)?.values ?? [];
  const rootDecls = collectDeclarationsForStyleSources({
    styleSourceIds: rootStyleSourceIds,
    styles,
    breakpointId,
  });

  if (styleManager.themes.length === 0) {
    const built = buildDtcgTokenDocument(rootDecls, true);
    const validation = validateDtcgExportDocument({
      format: "format",
      document: built.document,
      themeNames: [],
      baseTokenCount: built.exportedCount,
    });
    return {
      format: "format",
      filename: "project.tokens.json",
      document: built.document,
      json: JSON.stringify(built.document, null, 2),
      exportedVariableCount: built.exportedCount,
      exportedThemeCount: 0,
      skippedNonVariableCount: built.skippedNonVariableCount,
      skippedNonRepresentableCount: built.skippedNonRepresentableCount,
      ...validation,
    };
  }

  const baseBuilt = buildDtcgTokenDocument(rootDecls, false);
  let totalVars = baseBuilt.exportedCount;
  let totalSkipped = baseBuilt.skippedNonVariableCount;
  let totalNonRepresentable = baseBuilt.skippedNonRepresentableCount;

  const sets: Record<string, { sources: Array<Record<string, unknown>> }> = {
    base: {
      sources: [baseBuilt.document],
    },
  };
  const resolutionOrder: Array<{ $ref: string }> = [{ $ref: "#/sets/base" }];
  const themeTokenCounts = new Map<string, number>();
  let modifiers:
    | Record<
        string,
        {
          contexts: Record<string, Array<Record<string, unknown>>>;
          default?: string;
        }
      >
    | undefined;

  if (styleManager.themes.length === 1) {
    // Resolver §4.1.5.1: modifiers SHOULD have >= 2 contexts; emit single theme as a named set.
    const singleTheme = styleManager.themes[0]!;
    const themeDecls = collectDeclarationsForStyleSources({
      styleSourceIds: singleTheme.tokenIds,
      styles,
      breakpointId,
    });
    const themeBuilt = buildDtcgTokenDocument(
      themeDecls,
      false,
      baseBuilt.exportedKeysByVar,
      baseBuilt.exportedTypesByVar
    );
    totalVars += themeBuilt.exportedCount;
    totalSkipped += themeBuilt.skippedNonVariableCount;
    totalNonRepresentable += themeBuilt.skippedNonRepresentableCount;
    themeTokenCounts.set(singleTheme.name, themeBuilt.exportedCount);
    const themeSetKey =
      singleTheme.name === "base" ? "theme-base" : singleTheme.name;
    sets[themeSetKey] = {
      sources: [themeBuilt.document],
    };
    resolutionOrder.push({
      $ref: `#/sets/${escapeJsonPointer(themeSetKey)}`,
    });
  } else {
    const contexts: Record<string, Array<Record<string, unknown>>> = {};
    for (const theme of styleManager.themes) {
      const themeDecls = collectDeclarationsForStyleSources({
        styleSourceIds: theme.tokenIds,
        styles,
        breakpointId,
      });
      const themeBuilt = buildDtcgTokenDocument(
        themeDecls,
        false,
        baseBuilt.exportedKeysByVar,
        baseBuilt.exportedTypesByVar
      );
      contexts[theme.name] = [themeBuilt.document];
      themeTokenCounts.set(theme.name, themeBuilt.exportedCount);
      totalVars += themeBuilt.exportedCount;
      totalSkipped += themeBuilt.skippedNonVariableCount;
      totalNonRepresentable += themeBuilt.skippedNonRepresentableCount;
    }
    const activeTheme = styleManager.themes.find(
      (theme) => theme.id === styleManager.activeThemeId
    );
    modifiers = {
      theme: {
        contexts,
        ...(activeTheme !== undefined ? { default: activeTheme.name } : {}),
      },
    };
    resolutionOrder.push({ $ref: "#/modifiers/theme" });
  }

  const resolverDoc: Record<string, unknown> = {
    $schema: DTCG_RESOLVER_SCHEMA_URL,
    version: "2025.10",
    sets,
    ...(modifiers !== undefined ? { modifiers } : {}),
    resolutionOrder,
  };
  const validation = validateDtcgExportDocument({
    format: "resolver",
    document: resolverDoc,
    themeNames: styleManager.themes.map((theme) => theme.name),
    baseTokenCount: baseBuilt.exportedCount,
    themeTokenCounts,
  });

  return {
    format: "resolver",
    filename: "project.resolver.json",
    document: resolverDoc,
    json: JSON.stringify(resolverDoc, null, 2),
    exportedVariableCount: totalVars,
    exportedThemeCount: styleManager.themes.length,
    skippedNonVariableCount: totalSkipped,
    skippedNonRepresentableCount: totalNonRepresentable,
    ...validation,
  };
};
