import { z } from "zod";
import {
  deriveModeAttributeName,
  isSafeModeAttributeValue,
} from "../mode-runtime";

export const styleManagerCollectionId = z.string().min(1);
export const styleManagerGroupId = z.string().min(1);
export const styleManagerModeId = z.string().min(1);

export const styleManagerCollection = z.object({
  id: styleManagerCollectionId,
  name: z.string().trim().min(1),
  tokenIds: z.array(z.string().min(1)),
});

export type StyleManagerCollection = z.infer<typeof styleManagerCollection>;

export const styleManagerGroup = z.object({
  id: styleManagerGroupId,
  name: z.string().trim().min(1),
  styleSourceId: z.string().min(1),
  // Group members use CSS spelling for both ordinary and custom properties.
  properties: z.array(
    z
      .string()
      .trim()
      .min(1)
      .refine((name) => name !== "--")
  ),
});

export type StyleManagerGroup = z.infer<typeof styleManagerGroup>;

export const styleManagerMode = z.object({
  id: styleManagerModeId,
  name: z.string().trim().min(1),
  value: z.string().trim().min(1),
});

export type StyleManagerMode = z.infer<typeof styleManagerMode>;

export const styleManagerSettings = z
  .object({
    collections: z.array(styleManagerCollection).default([]),
    groups: z.array(styleManagerGroup).default([]),
    // Distinguish an intentionally empty layout from a source with no saved layout.
    emptyGroupSourceIds: z.array(z.string().min(1)).optional(),
    modes: z.array(styleManagerMode).default([]),
    siteModeIds: z.array(styleManagerModeId).default([]),
  })
  .superRefine((data, context) => {
    const collectionIds = new Set<string>();
    const collectionNames = new Set<string>();
    for (const [index, collection] of data.collections.entries()) {
      if (collectionIds.has(collection.id)) {
        context.addIssue({
          code: "custom",
          path: ["collections", index, "id"],
          message: "Duplicate collection id",
        });
      }
      collectionIds.add(collection.id);
      const normalizedName = collection.name.trim().toLowerCase();
      if (collectionNames.has(normalizedName)) {
        context.addIssue({
          code: "custom",
          path: ["collections", index, "name"],
          message: "Duplicate collection name",
        });
      }
      collectionNames.add(normalizedName);
    }

    const groupIds = new Set<string>();
    const groupNamesBySource = new Map<string, Set<string>>();
    const propertiesBySource = new Map<string, Set<string>>();
    for (const [index, group] of data.groups.entries()) {
      if (groupIds.has(group.id)) {
        context.addIssue({
          code: "custom",
          path: ["groups", index, "id"],
          message: "Duplicate variable group id",
        });
      }
      groupIds.add(group.id);
      let sourceNames = groupNamesBySource.get(group.styleSourceId);
      if (sourceNames === undefined) {
        sourceNames = new Set();
        groupNamesBySource.set(group.styleSourceId, sourceNames);
      }
      const normalizedName = group.name.trim().toLowerCase();
      if (sourceNames.has(normalizedName)) {
        context.addIssue({
          code: "custom",
          path: ["groups", index, "name"],
          message: "Duplicate variable group name in style source",
        });
      }
      sourceNames.add(normalizedName);

      let sourceVars = propertiesBySource.get(group.styleSourceId);
      if (sourceVars === undefined) {
        sourceVars = new Set();
        propertiesBySource.set(group.styleSourceId, sourceVars);
      }
      for (const [varIndex, variable] of group.properties.entries()) {
        if (sourceVars.has(variable)) {
          context.addIssue({
            code: "custom",
            path: ["groups", index, "properties", varIndex],
            message: `Variable ${variable} is assigned to multiple groups in the same style source`,
          });
        }
        sourceVars.add(variable);
      }
    }

    const modeIds = new Set<string>();
    const modePairs = new Set<string>();
    const modeById = new Map<
      string,
      { attribute: `data-${string}`; value: string }
    >();
    for (const [index, mode] of data.modes.entries()) {
      if (modeIds.has(mode.id)) {
        context.addIssue({
          code: "custom",
          path: ["modes", index, "id"],
          message: "Duplicate mode id",
        });
      }
      modeIds.add(mode.id);
      const attribute = deriveModeAttributeName(mode.name);
      if (attribute === undefined) {
        context.addIssue({
          code: "custom",
          path: ["modes", index, "name"],
          message:
            "Mode name must derive a valid non-reserved data-* attribute",
        });
      }
      if (isSafeModeAttributeValue(mode.value) === false) {
        context.addIssue({
          code: "custom",
          path: ["modes", index, "value"],
          message: "Mode value must be a safe attribute selector value",
        });
      }
      if (attribute !== undefined) {
        const pairKey = `${attribute}=${mode.value.trim().toLowerCase()}`;
        if (modePairs.has(pairKey)) {
          context.addIssue({
            code: "custom",
            path: ["modes", index, "value"],
            message: `Duplicate mode value "${mode.value}" for "${attribute}"`,
          });
        }
        modePairs.add(pairKey);
        modeById.set(mode.id, { attribute, value: mode.value.trim() });
      }
    }

    const seenSiteAttributes = new Set<string>();
    for (const [index, modeId] of data.siteModeIds.entries()) {
      const modeInfo = modeById.get(modeId);
      if (modeInfo === undefined) {
        context.addIssue({
          code: "custom",
          path: ["siteModeIds", index],
          message: "Site mode id must reference an existing mode",
        });
        continue;
      }
      if (seenSiteAttributes.has(modeInfo.attribute)) {
        context.addIssue({
          code: "custom",
          path: ["siteModeIds", index],
          message: `Only one site default mode can be active per attribute (${modeInfo.attribute})`,
        });
      }
      seenSiteAttributes.add(modeInfo.attribute);
    }
  });

export type StyleManagerSettings = z.infer<typeof styleManagerSettings>;

export const createEmptyStyleManagerSettings = (): StyleManagerSettings => ({
  collections: [],
  groups: [],
  modes: [],
  siteModeIds: [],
});

export const parseStyleManagerSettings = (
  value: unknown
): StyleManagerSettings => {
  if (value === undefined || value === null) {
    return createEmptyStyleManagerSettings();
  }
  return styleManagerSettings.parse(value);
};

export const canonicalizeModeIds = (
  modeIds: readonly string[] | undefined
): string[] => {
  if (modeIds === undefined || modeIds.length === 0) {
    return [];
  }
  return Array.from(new Set(modeIds)).sort();
};

export const getModeConditionKey = (
  modeIds: readonly string[] | undefined
): string => canonicalizeModeIds(modeIds).join(",");

export type ResolvedModeScope = {
  scopes: Array<readonly [attribute: `data-${string}`, value: string]>;
  scopeOrder: number;
};

/**
 * Resolve a declaration's `modes` array against project mode definitions into
 * ordered CSS `@scope` conditions and deterministic cascade rank.
 *
 * Returns `undefined` when any referenced mode ID is missing/invalid or two
 * modes share the same attribute name.
 */
export const resolveModeScopes = (
  modeIds: readonly string[] | undefined,
  modes: readonly StyleManagerMode[]
): ResolvedModeScope | undefined => {
  const canonical = canonicalizeModeIds(modeIds);
  if (canonical.length === 0) {
    return { scopes: [], scopeOrder: 0 };
  }
  const indexById = new Map<
    string,
    { index: number; attribute: `data-${string}`; value: string }
  >();
  for (let index = 0; index < modes.length; index += 1) {
    const mode = modes[index];
    const attribute = deriveModeAttributeName(mode.name);
    if (attribute !== undefined && isSafeModeAttributeValue(mode.value)) {
      indexById.set(mode.id, { index, attribute, value: mode.value });
    }
  }
  const resolved: Array<{
    index: number;
    attribute: `data-${string}`;
    value: string;
  }> = [];
  const seenAttributes = new Set<string>();
  for (const modeId of canonical) {
    const item = indexById.get(modeId);
    if (item === undefined || seenAttributes.has(item.attribute)) {
      return undefined;
    }
    seenAttributes.add(item.attribute);
    resolved.push(item);
  }
  resolved.sort((a, b) => a.index - b.index);
  // Compute a strictly increasing order number within each arity based on
  // defined mode order (highest mode index dominates, then next highest, etc.)
  // so later-defined modes win ties consistently.
  const base = Math.max(modes.length + 1, 2);
  let scopeOrder = 0;
  for (let i = resolved.length - 1; i >= 0; i -= 1) {
    scopeOrder = scopeOrder * base + (resolved[i].index + 1);
  }
  return {
    scopes: resolved.map((item) => [item.attribute, item.value] as const),
    scopeOrder,
  };
};

/**
 * Compare two mode conditions for CSS cascade precedence:
 * 1. Higher arity (combined modes) beats lower arity (single modes or base).
 * 2. At equal arity, later defined mode order wins.
 */
export const compareModeConditionPrecedence = (
  leftModeIds: readonly string[] | undefined,
  rightModeIds: readonly string[] | undefined,
  modes: readonly StyleManagerMode[]
): number => {
  const left = resolveModeScopes(leftModeIds, modes);
  const right = resolveModeScopes(rightModeIds, modes);
  const leftArity = left?.scopes.length ?? 0;
  const rightArity = right?.scopes.length ?? 0;
  if (leftArity !== rightArity) {
    return leftArity - rightArity;
  }
  return (left?.scopeOrder ?? 0) - (right?.scopeOrder ?? 0);
};

export const getSiteModeAttributes = (
  settings: Pick<StyleManagerSettings, "modes" | "siteModeIds"> | undefined
): Record<string, string> => {
  const attributes: Record<string, string> = {};
  if (settings === undefined || settings.siteModeIds.length === 0) {
    return attributes;
  }
  const modeById = new Map(settings.modes.map((mode) => [mode.id, mode]));
  for (const modeId of settings.siteModeIds) {
    const mode = modeById.get(modeId);
    if (mode === undefined) {
      continue;
    }
    const attribute = deriveModeAttributeName(mode.name);
    if (attribute !== undefined && isSafeModeAttributeValue(mode.value)) {
      attributes[attribute] = mode.value;
    }
  }
  return attributes;
};
