import { z } from "zod";
import {
  camelCaseProperty,
  cssTryParseValue,
  isValidDeclaration,
  parseColor,
  parseConicGradient,
  parseCssValue,
  parseLinearGradient,
  parseRadialGradient,
  units,
  validateSelector,
} from "@webstudio-is/css-data";
import {
  cssWideKeywords,
  hyphenateProperty,
  isKeyframesProperty,
  styleValue,
  toValue,
  type CssProperty,
  type StyleProperty,
  type StyleValue,
} from "@webstudio-is/css-engine";
import {
  ROOT_INSTANCE_ID,
  canonicalizeModeIds,
  cssVariableType,
  deriveModeAttributeName,
  getStyleDeclKey,
  isSafeModeAttributeValue,
  parseStyleManagerSettings,
  styleDeclDtcgMeta,
  styleManagerGroup,
  type CssVariableType,
  type StyleDecl,
  type StyleDeclDtcgMeta,
  type StyleManagerCollection,
  type StyleManagerMode,
  type StyleManagerSettings,
  type StyleManagerGroup,
} from "@webstudio-is/sdk";
import {
  compactBuilderPatchPayload,
  type BuilderPatch,
  type BuilderPatchChange,
} from "../contracts/patch";
import { createStyleManagerPatches } from "../state/style-manager-patches";
import type { BuilderState } from "../state/builder-state";
import type { BuilderRuntimeContext } from "./context";
import { throwBuilderRuntimeError } from "./errors";
import { createRuntimeMutation, type BuilderRuntimeMutation } from "./mutation";
import { isBaseWidthBreakpoint } from "./breakpoints";
import {
  getCssVariableRootTarget,
  validateCssVariableNameWithStyles,
} from "./styles";

const dimensionUnitSet = new Set<string>([
  ...units.length,
  ...units.percentage,
]);
const durationUnitSet = new Set<string>(units.time);
const colorFunctionNames = new Set<string>([
  "rgb",
  "rgba",
  "hsl",
  "hsla",
  "hwb",
  "lab",
  "lch",
  "oklab",
  "oklch",
  "color",
  "color-mix",
  "light-dark",
]);
const nonStrokeStyleBorderKeywords = new Set<string>(["none", "hidden"]);
const ambiguousFontWeightKeywords = new Set<string>(["normal"]);

const inferFromUnit = (unit: string): CssVariableType | undefined => {
  if (unit === "number") {
    return "number";
  }
  if (durationUnitSet.has(unit)) {
    return "duration";
  }
  if (dimensionUnitSet.has(unit)) {
    return "dimension";
  }
};

const getSingleAstNode = (cssText: string) => {
  const ast = cssTryParseValue(cssText);
  if (ast?.type === "Value" && ast.children.size === 1) {
    return ast.children.first ?? undefined;
  }
};

const inferFromCssText = (cssText: string): CssVariableType | undefined => {
  const trimmed = cssText.trim();
  if (trimmed.length === 0) {
    return;
  }
  const singleNode = getSingleAstNode(trimmed);
  const singleFunctionName =
    singleNode?.type === "Function" ? singleNode.name.toLowerCase() : undefined;

  if (parseColor(trimmed) !== undefined) {
    return "color";
  }
  if (
    singleFunctionName !== undefined &&
    colorFunctionNames.has(singleFunctionName)
  ) {
    const parsedColor = parseCssValue("color", trimmed);
    if (parsedColor.type !== "invalid" && parsedColor.type !== "var") {
      return "color";
    }
  }
  if (
    singleFunctionName !== undefined &&
    (parseLinearGradient(trimmed) !== undefined ||
      parseRadialGradient(trimmed) !== undefined ||
      parseConicGradient(trimmed) !== undefined)
  ) {
    return "gradient";
  }
  if (singleFunctionName === "cubic-bezier") {
    const parsedTiming = parseCssValue("transition-timing-function", trimmed);
    if (
      parsedTiming.type === "layers" &&
      parsedTiming.value.length === 1 &&
      parsedTiming.value[0]?.type === "function" &&
      parsedTiming.value[0].name.toLowerCase() === "cubic-bezier"
    ) {
      return "cubicBezier";
    }
  }
  if (singleNode?.type === "Number") {
    return "number";
  }
  const parsedDimension = parseCssValue("margin-top", trimmed);
  if (parsedDimension.type === "unit") {
    return inferFromUnit(parsedDimension.unit);
  }
  const parsedDuration = parseCssValue("transition-duration", trimmed);
  if (
    parsedDuration.type === "layers" &&
    parsedDuration.value.length === 1 &&
    parsedDuration.value[0]?.type === "unit"
  ) {
    return inferFromUnit(parsedDuration.value[0].unit);
  }
  if (
    parsedDuration.type === "unit" &&
    durationUnitSet.has(parsedDuration.unit)
  ) {
    return "duration";
  }
  const parsedStrokeStyle = parseCssValue("border-top-style", trimmed);
  if (
    parsedStrokeStyle.type === "keyword" &&
    cssWideKeywords.has(parsedStrokeStyle.value) === false &&
    nonStrokeStyleBorderKeywords.has(parsedStrokeStyle.value) === false
  ) {
    return "strokeStyle";
  }
  const parsedFontWeight = parseCssValue("font-weight", trimmed);
  if (
    parsedFontWeight.type === "keyword" &&
    cssWideKeywords.has(parsedFontWeight.value) === false &&
    ambiguousFontWeightKeywords.has(parsedFontWeight.value) === false
  ) {
    return "fontWeight";
  }
  const parsedShadow = parseCssValue("box-shadow", trimmed);
  if (
    parsedShadow.type === "layers" &&
    parsedShadow.value.length > 0 &&
    parsedShadow.value.every((layer) => layer.type === "shadow")
  ) {
    return "shadow";
  }
};

/**
 * Derive a suggested `CssVariableType` from a CSS variable's value (or its
 * resolved `var()` target). Pure suggestion only: callers must keep persisted
 * `StyleDecl.type` unset unless explicitly chosen by the user.
 */
export const inferCssVariableTypeFromValue = ({
  value,
  resolvedValue,
}: {
  value: StyleValue | undefined;
  resolvedValue?: StyleValue;
}): CssVariableType | undefined => {
  const candidate = resolvedValue ?? value;
  if (candidate === undefined) {
    return;
  }
  if (candidate.type === "color" || candidate.type === "rgb") {
    return "color";
  }
  if (candidate.type === "fontFamily") {
    return "fontFamily";
  }
  if (candidate.type === "shadow") {
    return "shadow";
  }
  if (
    candidate.type === "layers" &&
    candidate.value.length > 0 &&
    candidate.value.every((layer) => layer.type === "shadow")
  ) {
    return "shadow";
  }
  if (candidate.type === "unit") {
    return inferFromUnit(candidate.unit);
  }
  if (
    candidate.type === "function" &&
    candidate.name.toLowerCase() === "cubic-bezier"
  ) {
    return "cubicBezier";
  }
  if (candidate.type === "keyword" || candidate.type === "unparsed") {
    return inferFromCssText(toValue(candidate));
  }
  if (candidate.type === "var" && candidate.fallback !== undefined) {
    return inferCssVariableTypeFromValue({ value: candidate.fallback });
  }
};

// The public command response keeps its original membership field.
const toRuntimeGroup = ({ properties, ...group }: StyleManagerGroup) => ({
  ...group,
  variables: properties,
});

export const getStyleManagerSettings = (
  state: Pick<BuilderState, "projectSettings">
): StyleManagerSettings => {
  if (state.projectSettings === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Project settings namespace is missing"
    );
  }
  return parseStyleManagerSettings(state.projectSettings.styleManager);
};

const createStyleManagerSettingsPatch = (
  previous: StyleManagerSettings,
  next: StyleManagerSettings,
  movedGroupId?: string
): BuilderPatchChange => ({
  namespace: "projectSettings",
  patches: createStyleManagerPatches(
    previous,
    parseStyleManagerSettings(next),
    movedGroupId
  ),
});

const dedupeStrings = (values: readonly string[]): string[] =>
  Array.from(new Set(values));

const assertValidTokenIds = (
  state: Pick<BuilderState, "styleSources">,
  tokenIds: readonly string[]
) => {
  if (state.styleSources === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Style sources namespace is missing"
    );
  }
  for (const tokenId of tokenIds) {
    const source = state.styleSources.get(tokenId);
    if (source === undefined || source.type !== "token") {
      return throwBuilderRuntimeError(
        "NOT_FOUND",
        `Style token "${tokenId}" not found`
      );
    }
  }
};

const assertValidStyleSourceTarget = (
  state: Pick<BuilderState, "styleSources">,
  styleSourceId: string
) => {
  if (styleSourceId === ROOT_INSTANCE_ID) {
    return;
  }
  if (state.styleSources === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Style sources namespace is missing"
    );
  }
  const source = state.styleSources.get(styleSourceId);
  if (source === undefined) {
    return throwBuilderRuntimeError(
      "NOT_FOUND",
      `Style source "${styleSourceId}" not found`
    );
  }
};

const resolveBreakpointId = (
  state: Pick<BuilderState, "breakpoints">,
  breakpoint: string | undefined
): string => {
  if (state.breakpoints === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Breakpoints namespace is missing"
    );
  }
  if (breakpoint === undefined) {
    const base =
      Array.from(state.breakpoints.values()).find(isBaseWidthBreakpoint) ??
      Array.from(state.breakpoints.values())[0];
    if (base === undefined) {
      return throwBuilderRuntimeError("NOT_FOUND", "No breakpoints found");
    }
    return base.id;
  }
  if (state.breakpoints.has(breakpoint)) {
    return breakpoint;
  }
  const byLabel = Array.from(state.breakpoints.values()).find(
    (item) => item.label.toLowerCase() === breakpoint.toLowerCase()
  );
  if (byLabel !== undefined) {
    return byLabel.id;
  }
  return throwBuilderRuntimeError(
    "NOT_FOUND",
    `Breakpoint "${breakpoint}" not found`
  );
};

export const validateModeIdsAgainstSettings = (
  modeIds: readonly string[] | undefined,
  modes: readonly StyleManagerMode[]
): string[] | undefined => {
  const canonical = canonicalizeModeIds(modeIds);
  if (canonical.length === 0) {
    return undefined;
  }
  const modeById = new Map(modes.map((mode) => [mode.id, mode]));
  const seenAttributes = new Set<string>();
  for (const modeId of canonical) {
    const mode = modeById.get(modeId);
    if (mode === undefined) {
      return throwBuilderRuntimeError(
        "NOT_FOUND",
        `Style mode "${modeId}" not found`
      );
    }
    const attribute = deriveModeAttributeName(mode.name);
    if (attribute === undefined) {
      return throwBuilderRuntimeError(
        "BAD_REQUEST",
        `Style mode "${mode.name}" does not derive a valid data-* attribute`
      );
    }
    if (seenAttributes.has(attribute)) {
      return throwBuilderRuntimeError(
        "BAD_REQUEST",
        `Cannot combine multiple modes sharing attribute "${attribute}"`
      );
    }
    seenAttributes.add(attribute);
  }
  return canonical;
};

export type StyleModeDeleteImpact = {
  modeId: string;
  modeName: string;
  modeValue: string;
  attribute: `data-${string}`;
  singleDeclarationCount: number;
  combinedDeclarationCount: number;
  totalDeclarationCount: number;
  affectedStyleSourceIds: string[];
  wasSiteDefault: boolean;
};

export const getStyleModeDeleteImpact = (
  state: Pick<BuilderState, "projectSettings" | "styles">,
  modeId: string
): StyleModeDeleteImpact => {
  const settings = getStyleManagerSettings(state);
  const mode = settings.modes.find((item) => item.id === modeId);
  if (mode === undefined) {
    return throwBuilderRuntimeError(
      "NOT_FOUND",
      `Style mode "${modeId}" not found`
    );
  }
  const attribute = deriveModeAttributeName(mode.name);
  if (attribute === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      `Style mode "${mode.name}" has an invalid attribute name`
    );
  }
  let singleDeclarationCount = 0;
  let combinedDeclarationCount = 0;
  const affectedStyleSourceIds = new Set<string>();
  for (const decl of state.styles?.values() ?? []) {
    if (decl.modes === undefined || decl.modes.includes(modeId) === false) {
      continue;
    }
    if (decl.modes.length === 1) {
      singleDeclarationCount += 1;
    } else {
      combinedDeclarationCount += 1;
    }
    affectedStyleSourceIds.add(decl.styleSourceId);
  }
  return {
    modeId: mode.id,
    modeName: mode.name,
    modeValue: mode.value,
    attribute,
    singleDeclarationCount,
    combinedDeclarationCount,
    totalDeclarationCount: singleDeclarationCount + combinedDeclarationCount,
    affectedStyleSourceIds: Array.from(affectedStyleSourceIds).sort(),
    wasSiteDefault: settings.siteModeIds.includes(modeId),
  };
};

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

export const getStyleManager = (
  state: Pick<BuilderState, "projectSettings" | "styles" | "styleSources">
) => {
  const settings = getStyleManagerSettings(state);
  const existingTokenIds = new Set(
    Array.from(state.styleSources?.values() ?? [])
      .filter((source) => source.type === "token")
      .map((source) => source.id)
  );
  const singleCounts = new Map<string, number>();
  const combinedCounts = new Map<string, number>();
  for (const decl of state.styles?.values() ?? []) {
    if (decl.modes === undefined || decl.modes.length === 0) {
      continue;
    }
    const target = decl.modes.length === 1 ? singleCounts : combinedCounts;
    for (const modeId of decl.modes) {
      target.set(modeId, (target.get(modeId) ?? 0) + 1);
    }
  }
  return {
    collections: settings.collections.map((collection) => ({
      ...collection,
      tokenIds: collection.tokenIds.filter((id) => existingTokenIds.has(id)),
    })),
    variableGroups: settings.groups.map(toRuntimeGroup),
    modes: settings.modes.map((mode, order) => ({
      ...mode,
      attribute: deriveModeAttributeName(mode.name) ?? `data-${mode.name}`,
      order,
      singleDeclarationCount: singleCounts.get(mode.id) ?? 0,
      combinedDeclarationCount: combinedCounts.get(mode.id) ?? 0,
      isSiteDefault: settings.siteModeIds.includes(mode.id),
    })),
    siteModeIds: settings.siteModeIds,
  };
};

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

export const styleCollectionCreateInput = z.object({
  name: z.string().trim().min(1),
  tokenIds: z.array(z.string().min(1)).default([]),
});

export const createStyleCollection = (
  state: Pick<BuilderState, "projectSettings" | "styleSources">,
  input: z.infer<typeof styleCollectionCreateInput>,
  context: BuilderRuntimeContext
) => {
  const settings = getStyleManagerSettings(state);
  const name = input.name.trim();
  const normalized = name.toLowerCase();
  if (
    settings.collections.some(
      (collection) => collection.name.trim().toLowerCase() === normalized
    )
  ) {
    return throwBuilderRuntimeError(
      "CONFLICT",
      `A collection named "${name}" already exists`
    );
  }
  const tokenIds = dedupeStrings(input.tokenIds);
  assertValidTokenIds(state, tokenIds);
  const collection: StyleManagerCollection = {
    id: context.createId(),
    name,
    tokenIds,
  };
  const next: StyleManagerSettings = {
    ...settings,
    collections: [...settings.collections, collection],
  };
  return createRuntimeMutation({
    payload: [createStyleManagerSettingsPatch(settings, next)],
    result: { collectionId: collection.id, collection },
    invalidatesNamespaces: ["projectSettings"],
  });
};

export const styleCollectionUpdateInput = z.object({
  collectionId: z.string().min(1),
  name: z.string().trim().min(1).optional(),
  tokenIds: z.array(z.string().min(1)).optional(),
  addTokenIds: z.array(z.string().min(1)).optional(),
  removeTokenIds: z.array(z.string().min(1)).optional(),
});

export const updateStyleCollection = (
  state: Pick<BuilderState, "projectSettings" | "styleSources">,
  input: z.infer<typeof styleCollectionUpdateInput>
) => {
  const settings = getStyleManagerSettings(state);
  const index = settings.collections.findIndex(
    (item) => item.id === input.collectionId
  );
  if (index === -1) {
    return throwBuilderRuntimeError(
      "NOT_FOUND",
      `Collection "${input.collectionId}" not found`
    );
  }
  const current = settings.collections[index];
  const nextName = input.name?.trim() ?? current.name;
  const normalized = nextName.toLowerCase();
  if (
    settings.collections.some(
      (item, idx) =>
        idx !== index && item.name.trim().toLowerCase() === normalized
    )
  ) {
    return throwBuilderRuntimeError(
      "CONFLICT",
      `A collection named "${nextName}" already exists`
    );
  }
  let nextTokenIds =
    input.tokenIds !== undefined
      ? dedupeStrings(input.tokenIds)
      : [...current.tokenIds];
  if (input.addTokenIds !== undefined && input.addTokenIds.length > 0) {
    nextTokenIds = dedupeStrings([...nextTokenIds, ...input.addTokenIds]);
  }
  if (input.removeTokenIds !== undefined && input.removeTokenIds.length > 0) {
    const removed = new Set(input.removeTokenIds);
    nextTokenIds = nextTokenIds.filter((id) => removed.has(id) === false);
  }
  assertValidTokenIds(state, nextTokenIds);
  const updated: StyleManagerCollection = {
    ...current,
    name: nextName,
    tokenIds: nextTokenIds,
  };
  const collections = [...settings.collections];
  collections[index] = updated;
  return createRuntimeMutation({
    payload: [
      createStyleManagerSettingsPatch(settings, { ...settings, collections }),
    ],
    result: { collectionId: updated.id, collection: updated },
    invalidatesNamespaces: ["projectSettings"],
  });
};

export const styleCollectionDeleteInput = z.object({
  collectionId: z.string().min(1),
});

export const deleteStyleCollection = (
  state: Pick<BuilderState, "projectSettings">,
  input: z.infer<typeof styleCollectionDeleteInput>
) => {
  const settings = getStyleManagerSettings(state);
  const exists = settings.collections.some(
    (item) => item.id === input.collectionId
  );
  if (exists === false) {
    return throwBuilderRuntimeError(
      "NOT_FOUND",
      `Collection "${input.collectionId}" not found`
    );
  }
  const collections = settings.collections.filter(
    (item) => item.id !== input.collectionId
  );
  return createRuntimeMutation({
    payload: [
      createStyleManagerSettingsPatch(settings, { ...settings, collections }),
    ],
    result: { collectionId: input.collectionId },
    invalidatesNamespaces: ["projectSettings"],
  });
};

// ---------------------------------------------------------------------------
// User-defined Variable Groups
// ---------------------------------------------------------------------------

const customPropertyNameSchema = z
  .string()
  .refine((name) => name.startsWith("--") && name.length > 2, {
    message: "CSS variable name must start with --",
  });

export const variableGroupCreateInput = z.object({
  styleSourceId: z.string().min(1),
  name: z.string().trim().min(1),
  variables: styleManagerGroup.shape.properties.default([]),
});

export const createVariableGroup = (
  state: Pick<BuilderState, "projectSettings" | "styleSources">,
  input: z.infer<typeof variableGroupCreateInput>,
  context: BuilderRuntimeContext
) => {
  assertValidStyleSourceTarget(state, input.styleSourceId);
  const settings = getStyleManagerSettings(state);
  const name = input.name.trim();
  const normalized = name.toLowerCase();
  if (
    settings.groups.some(
      (group) =>
        group.styleSourceId === input.styleSourceId &&
        group.name.trim().toLowerCase() === normalized
    )
  ) {
    return throwBuilderRuntimeError(
      "CONFLICT",
      `A variable group named "${name}" already exists in this style source`
    );
  }
  const variables = dedupeStrings(input.variables);
  const assignedSet = new Set(variables);
  // Move listed variables out of any previous group in the same style source
  const cleanedGroups = settings.groups.map((group) =>
    group.styleSourceId === input.styleSourceId
      ? {
          ...group,
          properties: group.properties.filter(
            (v) => assignedSet.has(v) === false
          ),
        }
      : group
  );
  const group: StyleManagerGroup = {
    id: context.createId(),
    styleSourceId: input.styleSourceId,
    name,
    properties: variables,
  };
  return createRuntimeMutation({
    payload: [
      createStyleManagerSettingsPatch(settings, {
        ...settings,
        groups: [...cleanedGroups, group],
        emptyGroupSourceIds: settings.emptyGroupSourceIds?.filter(
          (id) => id !== group.styleSourceId
        ),
      }),
    ],
    result: { groupId: group.id, group: toRuntimeGroup(group) },
    invalidatesNamespaces: ["projectSettings"],
  });
};

export const variableGroupUpdateInput = z.object({
  groupId: z.string().min(1),
  name: z.string().trim().min(1).optional(),
  variables: styleManagerGroup.shape.properties.optional(),
  addVariables: styleManagerGroup.shape.properties.optional(),
  removeVariables: styleManagerGroup.shape.properties.optional(),
  index: z.number().int().min(0).optional(),
});

export const updateVariableGroup = (
  state: Pick<BuilderState, "projectSettings">,
  input: z.infer<typeof variableGroupUpdateInput>
) => {
  const settings = getStyleManagerSettings(state);
  const currentIndex = settings.groups.findIndex(
    (item) => item.id === input.groupId
  );
  if (currentIndex === -1) {
    return throwBuilderRuntimeError(
      "NOT_FOUND",
      `Variable group "${input.groupId}" not found`
    );
  }
  const current = settings.groups[currentIndex];
  const nextName = input.name?.trim() ?? current.name;
  const normalized = nextName.toLowerCase();
  if (
    settings.groups.some(
      (item, idx) =>
        idx !== currentIndex &&
        item.styleSourceId === current.styleSourceId &&
        item.name.trim().toLowerCase() === normalized
    )
  ) {
    return throwBuilderRuntimeError(
      "CONFLICT",
      `A variable group named "${nextName}" already exists in this style source`
    );
  }
  let nextVariables =
    input.variables !== undefined
      ? dedupeStrings(input.variables)
      : [...current.properties];
  if (input.addVariables !== undefined && input.addVariables.length > 0) {
    nextVariables = dedupeStrings([...nextVariables, ...input.addVariables]);
  }
  if (input.removeVariables !== undefined && input.removeVariables.length > 0) {
    const removed = new Set(input.removeVariables);
    nextVariables = nextVariables.filter((v) => removed.has(v) === false);
  }
  const assignedSet = new Set(nextVariables);
  const updatedGroup: StyleManagerGroup = {
    ...current,
    name: nextName,
    properties: nextVariables,
  };
  let nextGroups = settings.groups.map((group, idx) => {
    if (idx === currentIndex) {
      return updatedGroup;
    }
    if (group.styleSourceId === current.styleSourceId) {
      return {
        ...group,
        properties: group.properties.filter(
          (v) => assignedSet.has(v) === false
        ),
      };
    }
    return group;
  });
  if (input.index !== undefined) {
    const clampedIndex = Math.min(
      Math.max(0, input.index),
      nextGroups.length - 1
    );
    const [moved] = nextGroups.splice(currentIndex, 1);
    nextGroups = [
      ...nextGroups.slice(0, clampedIndex),
      moved,
      ...nextGroups.slice(clampedIndex),
    ];
  }
  return createRuntimeMutation({
    payload: [
      createStyleManagerSettingsPatch(
        settings,
        {
          ...settings,
          groups: nextGroups,
        },
        input.index === undefined ? undefined : input.groupId
      ),
    ],
    result: { groupId: updatedGroup.id, group: toRuntimeGroup(updatedGroup) },
    invalidatesNamespaces: ["projectSettings"],
  });
};

export const variableGroupDeleteInput = z.object({
  groupId: z.string().min(1),
});

export const deleteVariableGroup = (
  state: Pick<BuilderState, "projectSettings">,
  input: z.infer<typeof variableGroupDeleteInput>
) => {
  const settings = getStyleManagerSettings(state);
  const removed = settings.groups.find((item) => item.id === input.groupId);
  if (!removed) {
    return throwBuilderRuntimeError(
      "NOT_FOUND",
      `Variable group "${input.groupId}" not found`
    );
  }
  const groups = settings.groups.filter((item) => item.id !== input.groupId);
  return createRuntimeMutation({
    payload: [
      createStyleManagerSettingsPatch(settings, {
        ...settings,
        groups,
        ...(!groups.some(
          (group) => group.styleSourceId === removed.styleSourceId
        ) && {
          emptyGroupSourceIds: [
            ...(settings.emptyGroupSourceIds ?? []),
            removed.styleSourceId,
          ],
        }),
      }),
    ],
    result: { groupId: input.groupId },
    invalidatesNamespaces: ["projectSettings"],
  });
};

// ---------------------------------------------------------------------------
// Modes
// ---------------------------------------------------------------------------

export const styleModeCreateInput = z.object({
  name: z.string().trim().min(1),
  value: z.string().trim().min(1),
  index: z.number().int().min(0).optional(),
});

export const createStyleMode = (
  state: Pick<BuilderState, "projectSettings">,
  input: z.infer<typeof styleModeCreateInput>,
  context: BuilderRuntimeContext
) => {
  const settings = getStyleManagerSettings(state);
  const name = input.name.trim();
  const value = input.value.trim();
  const attribute = deriveModeAttributeName(name);
  if (attribute === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      `Mode name "${name}" cannot derive a valid non-reserved data-* attribute`
    );
  }
  if (isSafeModeAttributeValue(value) === false) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      `Mode value "${value}" is not a valid attribute selector value`
    );
  }
  const duplicate = settings.modes.some(
    (mode) =>
      deriveModeAttributeName(mode.name) === attribute &&
      mode.value.trim().toLowerCase() === value.toLowerCase()
  );
  if (duplicate) {
    return throwBuilderRuntimeError(
      "CONFLICT",
      `Mode "${attribute}=${value}" already exists`
    );
  }
  const mode: StyleManagerMode = {
    id: context.createId(),
    name,
    value,
  };
  const modes = [...settings.modes];
  if (input.index !== undefined) {
    const clamped = Math.min(Math.max(0, input.index), modes.length);
    modes.splice(clamped, 0, mode);
  } else {
    modes.push(mode);
  }
  return createRuntimeMutation({
    payload: [
      createStyleManagerSettingsPatch(settings, { ...settings, modes }),
    ],
    result: { modeId: mode.id, mode, attribute },
    invalidatesNamespaces: ["projectSettings"],
  });
};

export const styleModeUpdateInput = z.object({
  modeId: z.string().min(1),
  name: z.string().trim().min(1).optional(),
  value: z.string().trim().min(1).optional(),
  index: z.number().int().min(0).optional(),
});

const collectUnrewrittenModeReferences = ({
  state,
  oldAttribute,
  oldValue,
}: {
  state: Pick<BuilderState, "props" | "dataSources" | "projectSettings">;
  oldAttribute: string;
  oldValue: string;
}): Array<{
  location: "customCode" | "prop" | "dataSource";
  id: string;
  detail: string;
}> => {
  const references: Array<{
    location: "customCode" | "prop" | "dataSource";
    id: string;
    detail: string;
  }> = [];
  const customCode = state.projectSettings?.meta.code;
  if (customCode && customCode.includes(oldAttribute)) {
    references.push({
      location: "customCode",
      id: "projectSettings.meta.code",
      detail: `Custom code references "${oldAttribute}"`,
    });
  }
  for (const prop of state.props?.values() ?? []) {
    if (prop.name === oldAttribute && prop.type !== "string") {
      references.push({
        location: "prop",
        id: prop.id,
        detail: `Dynamic prop "${prop.name}" on instance "${prop.instanceId}" cannot be safely rewritten`,
      });
    } else if (
      prop.type === "string" &&
      prop.name !== oldAttribute &&
      (prop.value.includes(oldAttribute) ||
        prop.value.includes(`${oldAttribute}="${oldValue}"`))
    ) {
      references.push({
        location: "prop",
        id: prop.id,
        detail: `String prop "${prop.name}" on instance "${prop.instanceId}" mentions "${oldAttribute}"`,
      });
    }
  }
  for (const ds of state.dataSources?.values() ?? []) {
    if (
      ds.type === "variable" &&
      ds.value.type === "string" &&
      ds.value.value.includes(oldAttribute)
    ) {
      references.push({
        location: "dataSource",
        id: ds.id,
        detail: `Variable "${ds.name}" mentions "${oldAttribute}"`,
      });
    }
  }
  return references;
};

export const updateStyleMode = (
  state: Pick<
    BuilderState,
    "projectSettings" | "props" | "dataSources" | "styles"
  >,
  input: z.infer<typeof styleModeUpdateInput>
) => {
  const settings = getStyleManagerSettings(state);
  const currentIndex = settings.modes.findIndex(
    (item) => item.id === input.modeId
  );
  if (currentIndex === -1) {
    return throwBuilderRuntimeError(
      "NOT_FOUND",
      `Style mode "${input.modeId}" not found`
    );
  }
  const current = settings.modes[currentIndex];
  const oldAttribute = deriveModeAttributeName(current.name);
  const nextName = input.name?.trim() ?? current.name;
  const nextValue = input.value?.trim() ?? current.value;
  const nextAttribute = deriveModeAttributeName(nextName);
  if (nextAttribute === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      `Mode name "${nextName}" cannot derive a valid non-reserved data-* attribute`
    );
  }
  if (isSafeModeAttributeValue(nextValue) === false) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      `Mode value "${nextValue}" is not a valid attribute selector value`
    );
  }
  const duplicate = settings.modes.some(
    (mode, idx) =>
      idx !== currentIndex &&
      deriveModeAttributeName(mode.name) === nextAttribute &&
      mode.value.trim().toLowerCase() === nextValue.toLowerCase()
  );
  if (duplicate) {
    return throwBuilderRuntimeError(
      "CONFLICT",
      `Mode "${nextAttribute}=${nextValue}" already exists`
    );
  }
  const updatedMode: StyleManagerMode = {
    ...current,
    name: nextName,
    value: nextValue,
  };
  let nextModes = [...settings.modes];
  nextModes[currentIndex] = updatedMode;
  if (input.index !== undefined) {
    const clamped = Math.min(Math.max(0, input.index), nextModes.length - 1);
    const [moved] = nextModes.splice(currentIndex, 1);
    nextModes = [
      ...nextModes.slice(0, clamped),
      moved,
      ...nextModes.slice(clamped),
    ];
  }
  const occupied = new Set<string>();
  if (oldAttribute !== nextAttribute) {
    validateModeIdsAgainstSettings(settings.siteModeIds, nextModes);
    for (const decl of state.styles?.values() ?? []) {
      if (decl.modes?.includes(current.id) && decl.modes.length > 1) {
        validateModeIdsAgainstSettings(decl.modes, nextModes);
      }
    }
    for (const prop of state.props?.values() ?? []) {
      if (prop.name === nextAttribute) {
        occupied.add(prop.instanceId);
      }
    }
  }

  const propPatches: BuilderPatch[] = [];
  let rewrittenPropCount = 0;
  let unrewrittenReferences: ReturnType<
    typeof collectUnrewrittenModeReferences
  > = [];
  const attributeOrValueChanged =
    oldAttribute !== undefined &&
    (oldAttribute !== nextAttribute || current.value !== nextValue);
  if (attributeOrValueChanged) {
    for (const [propId, prop] of state.props ?? []) {
      if (
        prop.type === "string" &&
        prop.name === oldAttribute &&
        prop.value === current.value
      ) {
        if (occupied.has(prop.instanceId)) {
          return throwBuilderRuntimeError(
            "CONFLICT",
            `Cannot combine multiple modes sharing attribute "${nextAttribute}"`
          );
        }
        propPatches.push({
          op: "replace",
          path: [propId],
          value: {
            ...prop,
            name: nextAttribute,
            value: nextValue,
          },
        });
        rewrittenPropCount += 1;
      }
    }
    unrewrittenReferences = collectUnrewrittenModeReferences({
      state,
      oldAttribute,
      oldValue: current.value,
    });
  }

  const payload = compactBuilderPatchPayload([
    createStyleManagerSettingsPatch(settings, {
      ...settings,
      modes: nextModes,
    }),
    { namespace: "props", patches: propPatches },
  ]);

  return createRuntimeMutation({
    payload,
    result: {
      modeId: updatedMode.id,
      mode: updatedMode,
      attribute: nextAttribute,
      rewrittenPropCount,
      unrewrittenReferences,
    },
    invalidatesNamespaces:
      propPatches.length > 0
        ? ["projectSettings", "props"]
        : ["projectSettings"],
  });
};

export const styleModeDeleteInput = z.object({
  modeId: z.string().min(1),
  force: z
    .boolean()
    .optional()
    .describe(
      "Must be true to delete a mode that has conditional style declarations (both single-mode and combined-mode declarations referencing this mode will be removed; underlying tokens are preserved)."
    ),
});

export const deleteStyleMode = (
  state: Pick<BuilderState, "projectSettings" | "styles" | "props">,
  input: z.infer<typeof styleModeDeleteInput>
) => {
  const settings = getStyleManagerSettings(state);
  if (state.styles === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Styles namespace is missing"
    );
  }
  const impact = getStyleModeDeleteImpact(state, input.modeId);
  if (impact.totalDeclarationCount > 0 && input.force !== true) {
    return throwBuilderRuntimeError(
      "CONFLICT",
      `Mode "${impact.attribute}=${impact.modeValue}" has ${impact.totalDeclarationCount} conditional declaration(s) (${impact.singleDeclarationCount} single-mode, ${impact.combinedDeclarationCount} combined). Pass force: true to delete this mode and its conditional declarations while keeping underlying tokens.`
    );
  }
  const stylePatches: BuilderPatch[] = [];
  for (const [styleKey, decl] of state.styles) {
    if (decl.modes?.includes(input.modeId)) {
      stylePatches.push({ op: "remove", path: [styleKey] });
    }
  }
  const propPatches: BuilderPatch[] = [];
  for (const [id, prop] of state.props ?? []) {
    if (
      prop.type === "string" &&
      prop.name === impact.attribute &&
      prop.value === impact.modeValue
    ) {
      propPatches.push({ op: "remove", path: [id] });
    }
  }
  const nextSettings: StyleManagerSettings = {
    ...settings,
    modes: settings.modes.filter((item) => item.id !== input.modeId),
    siteModeIds: settings.siteModeIds.filter((id) => id !== input.modeId),
  };
  const payload = compactBuilderPatchPayload([
    createStyleManagerSettingsPatch(settings, nextSettings),
    { namespace: "styles", patches: stylePatches },
    { namespace: "props", patches: propPatches },
  ]);
  return createRuntimeMutation({
    payload,
    result: {
      modeId: input.modeId,
      removedDeclarationCount: stylePatches.length,
      singleDeclarationCount: impact.singleDeclarationCount,
      combinedDeclarationCount: impact.combinedDeclarationCount,
    },
    invalidatesNamespaces: payload.map((change) => change.namespace),
  });
};

export const siteModesSetInput = z.object({
  modeIds: z.array(z.string().min(1)),
});

export const setSiteModes = (
  state: Pick<BuilderState, "projectSettings">,
  input: z.infer<typeof siteModesSetInput>
) => {
  const settings = getStyleManagerSettings(state);
  const validated = validateModeIdsAgainstSettings(
    input.modeIds,
    settings.modes
  );
  const nextSiteModeIds = validated ?? [];
  return createRuntimeMutation({
    payload: [
      createStyleManagerSettingsPatch(settings, {
        ...settings,
        siteModeIds: nextSiteModeIds,
      }),
    ],
    result: { siteModeIds: nextSiteModeIds },
    invalidatesNamespaces: ["projectSettings"],
  });
};

// ---------------------------------------------------------------------------
// Per-declaration editing (works with modes, breakpoints, states, locked tokens)
// ---------------------------------------------------------------------------

export const styleManagerSetDeclarationInput = z.object({
  styleSourceId: z.string().min(1),
  property: z.string().min(1),
  value: z.union([z.string(), styleValue]),
  breakpoint: z.string().optional(),
  state: z.string().optional(),
  modeIds: z.array(z.string().min(1)).optional(),
  type: cssVariableType.nullable().optional(),
  dtcg: styleDeclDtcgMeta.nullable().optional(),
});

const parseStyleManagerDeclValue = (
  property: CssProperty,
  value: string | StyleValue
): StyleValue => {
  if (typeof value !== "string") {
    return value;
  }
  const trimmed = value.trim();
  if (property.startsWith("--")) {
    return parseCssValue(property, trimmed);
  }
  if (isValidDeclaration(property, trimmed) === false) {
    const parsed = parseCssValue(property, trimmed);
    if (parsed.type === "invalid") {
      return throwBuilderRuntimeError(
        "BAD_REQUEST",
        `Invalid CSS value "${trimmed}" for property "${property}"`
      );
    }
    return parsed;
  }
  return parseCssValue(property, trimmed);
};

export const setStyleManagerDeclaration = (
  state: Pick<
    BuilderState,
    | "breakpoints"
    | "styles"
    | "styleSources"
    | "styleSourceSelections"
    | "projectSettings"
  >,
  input: z.infer<typeof styleManagerSetDeclarationInput>,
  context: BuilderRuntimeContext
) => {
  if (
    state.styles === undefined ||
    state.styleSources === undefined ||
    state.styleSourceSelections === undefined
  ) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Style namespaces are missing"
    );
  }
  const settings = getStyleManagerSettings(state);
  const modes = validateModeIdsAgainstSettings(input.modeIds, settings.modes);
  const breakpointId = resolveBreakpointId(state, input.breakpoint);
  if (
    input.state !== undefined &&
    input.state !== "" &&
    validateSelector(input.state).success === false
  ) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      `Invalid state selector "${input.state}"`
    );
  }
  const normalizedState =
    input.state === undefined || input.state === "" ? undefined : input.state;
  const hyphenated = hyphenateProperty(input.property) as CssProperty;
  if (isKeyframesProperty(hyphenated)) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Use keyframes operations to edit @keyframes"
    );
  }
  const isCustomProperty = hyphenated.startsWith("--");
  if (isCustomProperty) {
    const nameError = validateCssVariableNameWithStyles({
      name: hyphenated,
      styles: [],
    });
    if (nameError !== undefined) {
      return throwBuilderRuntimeError("BAD_REQUEST", nameError.message);
    }
  } else if (input.type !== undefined && input.type !== null) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Type metadata is only supported on CSS custom properties (--*)"
    );
  }

  const styleSourcesPatches: BuilderPatch[] = [];
  const styleSourceSelectionPatches: BuilderPatch[] = [];
  let targetStyleSourceId = input.styleSourceId;
  if (input.styleSourceId === ROOT_INSTANCE_ID) {
    const rootTarget = getCssVariableRootTarget(state, breakpointId);
    if (rootTarget.styleSourceId !== undefined) {
      targetStyleSourceId = rootTarget.styleSourceId;
    } else {
      const localId = context.createId();
      targetStyleSourceId = localId;
      styleSourcesPatches.push({
        op: "add",
        path: [localId],
        value: { type: "local", id: localId },
      });
      const existingSelection =
        state.styleSourceSelections.get(ROOT_INSTANCE_ID);
      if (existingSelection === undefined) {
        styleSourceSelectionPatches.push({
          op: "add",
          path: [ROOT_INSTANCE_ID],
          value: { instanceId: ROOT_INSTANCE_ID, values: [localId] },
        });
      } else {
        styleSourceSelectionPatches.push({
          op: "replace",
          path: [ROOT_INSTANCE_ID, "values"],
          value: [...existingSelection.values, localId],
        });
      }
    }
  } else {
    assertValidStyleSourceTarget(state, input.styleSourceId);
  }

  const storedProperty = (
    isCustomProperty ? hyphenated : camelCaseProperty(hyphenated)
  ) as StyleProperty;
  const parsedValue = parseStyleManagerDeclValue(hyphenated, input.value);
  const declKey = getStyleDeclKey({
    styleSourceId: targetStyleSourceId,
    breakpointId,
    state: normalizedState,
    modes,
    property: storedProperty,
  });
  const existing = state.styles.get(declKey);
  const nextType =
    input.type === null
      ? undefined
      : input.type !== undefined
        ? input.type
        : existing?.type;
  const nextDtcg: StyleDeclDtcgMeta | undefined =
    input.dtcg === null
      ? undefined
      : input.dtcg !== undefined
        ? input.dtcg
        : existing?.dtcg;
  const nextDecl: StyleDecl = {
    styleSourceId: targetStyleSourceId,
    breakpointId,
    ...(normalizedState !== undefined ? { state: normalizedState } : {}),
    ...(modes !== undefined ? { modes } : {}),
    property: storedProperty,
    value:
      parsedValue.hidden === undefined && existing?.value.hidden === true
        ? { ...parsedValue, hidden: true }
        : parsedValue,
    ...(existing?.listed ? { listed: existing.listed } : {}),
    ...(nextType !== undefined ? { type: nextType } : {}),
    ...(nextDtcg !== undefined ? { dtcg: nextDtcg } : {}),
  };

  const payload = compactBuilderPatchPayload([
    { namespace: "styleSources", patches: styleSourcesPatches },
    {
      namespace: "styleSourceSelections",
      patches: styleSourceSelectionPatches,
    },
    {
      namespace: "styles",
      patches: [
        {
          op: existing === undefined ? "add" : "replace",
          path: [declKey],
          value: nextDecl,
        },
      ],
    },
  ]);

  return createRuntimeMutation({
    payload,
    result: {
      styleKey: declKey,
      styleSourceId: targetStyleSourceId,
      breakpointId,
      property: hyphenated,
      modes: modes ?? [],
      type: nextType ?? null,
    },
    invalidatesNamespaces:
      styleSourcesPatches.length > 0
        ? ["styles", "styleSources", "styleSourceSelections"]
        : ["styles"],
  });
};

export const styleManagerDeleteDeclarationsInput = z.object({
  declarations: z
    .array(
      z.object({
        styleSourceId: z.string().min(1),
        property: z.string().min(1),
        breakpoint: z.string().optional(),
        state: z.string().optional(),
        modeIds: z.array(z.string().min(1)).optional(),
      })
    )
    .min(1),
});

export const deleteStyleManagerDeclarations = (
  state: Pick<
    BuilderState,
    | "breakpoints"
    | "styles"
    | "styleSources"
    | "styleSourceSelections"
    | "projectSettings"
  >,
  input: z.infer<typeof styleManagerDeleteDeclarationsInput>
) => {
  if (state.styles === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Styles namespace is missing"
    );
  }
  const settings = getStyleManagerSettings(state);
  const stylePatches: BuilderPatch[] = [];
  const removedKeys: string[] = [];
  const seenKeys = new Set<string>();

  for (const item of input.declarations) {
    const breakpointId = resolveBreakpointId(state, item.breakpoint);
    const modes = canonicalizeModeIds(item.modeIds);
    const normalizedModes = modes.length > 0 ? modes : undefined;
    const normalizedState =
      item.state === undefined || item.state === "" ? undefined : item.state;
    const sourceId =
      item.styleSourceId === ROOT_INSTANCE_ID
        ? getCssVariableRootTarget(state, breakpointId).styleSourceId
        : item.styleSourceId;
    if (sourceId === undefined) {
      continue;
    }
    const hyphenated: string = item.property.startsWith("--")
      ? item.property
      : hyphenateProperty(item.property as never);
    const storedProperty = (
      hyphenated.startsWith("--")
        ? hyphenated
        : camelCaseProperty(hyphenated as never)
    ) as StyleProperty;

    const key = getStyleDeclKey({
      styleSourceId: sourceId,
      breakpointId,
      state: normalizedState,
      modes: normalizedModes,
      property: storedProperty,
    });
    if (state.styles.has(key) && seenKeys.has(key) === false) {
      seenKeys.add(key);
      removedKeys.push(key);
      stylePatches.push({ op: "remove", path: [key] });
    }
  }

  // Keep the group membership until the last conditional definition is removed.
  const activeBySource = new Map<string, Set<string>>();
  const rootIds = new Set(
    state.styleSourceSelections?.get(ROOT_INSTANCE_ID)?.values
  );
  for (const [key, decl] of state.styles) {
    if (seenKeys.has(key)) {
      continue;
    }
    const sourceId =
      rootIds.has(decl.styleSourceId) &&
      state.styleSources?.get(decl.styleSourceId)?.type === "local"
        ? ROOT_INSTANCE_ID
        : decl.styleSourceId;
    let active = activeBySource.get(sourceId);
    if (active === undefined) {
      active = new Set();
      activeBySource.set(sourceId, active);
    }
    active.add(hyphenateProperty(decl.property as string));
  }
  let groupsChanged = false;
  const nextVariableGroups = settings.groups.map((group) => {
    const active = activeBySource.get(group.styleSourceId);
    const filtered = group.properties.filter((v) => active?.has(v) === true);
    if (filtered.length !== group.properties.length) {
      groupsChanged = true;
      return { ...group, properties: filtered };
    }
    return group;
  });

  const payload = compactBuilderPatchPayload([
    { namespace: "styles", patches: stylePatches },
    ...(groupsChanged
      ? [
          createStyleManagerSettingsPatch(settings, {
            ...settings,
            groups: nextVariableGroups,
          }),
        ]
      : []),
  ]);

  return createRuntimeMutation({
    payload,
    result: { styleKeys: removedKeys },
    invalidatesNamespaces: groupsChanged
      ? ["styles", "projectSettings"]
      : ["styles"],
  });
};

export const cssVariableTypeSetInput = z.object({
  styleSourceId: z.string().min(1),
  property: customPropertyNameSchema,
  breakpoint: z.string().optional(),
  state: z.string().optional(),
  modeIds: z.array(z.string().min(1)).optional(),
  type: cssVariableType.nullable(),
});

export const setCssVariableType = (
  state: Pick<
    BuilderState,
    | "breakpoints"
    | "styles"
    | "styleSources"
    | "styleSourceSelections"
    | "projectSettings"
  >,
  input: z.infer<typeof cssVariableTypeSetInput>
) => {
  if (state.styles === undefined) {
    return throwBuilderRuntimeError(
      "BAD_REQUEST",
      "Styles namespace is missing"
    );
  }
  const settings = getStyleManagerSettings(state);
  const modes = validateModeIdsAgainstSettings(input.modeIds, settings.modes);
  const breakpointId = resolveBreakpointId(state, input.breakpoint);
  const normalizedState =
    input.state === undefined || input.state === "" ? undefined : input.state;
  const sourceId =
    input.styleSourceId === ROOT_INSTANCE_ID
      ? getCssVariableRootTarget(state, breakpointId).styleSourceId
      : input.styleSourceId;
  const foundKey =
    sourceId === undefined
      ? undefined
      : getStyleDeclKey({
          styleSourceId: sourceId,
          breakpointId,
          state: normalizedState,
          modes,
          property: input.property as StyleProperty,
        });
  const foundDecl =
    foundKey === undefined ? undefined : state.styles.get(foundKey);
  if (foundKey === undefined || foundDecl === undefined) {
    return throwBuilderRuntimeError(
      "NOT_FOUND",
      `CSS variable declaration "${input.property}" not found for the specified condition`
    );
  }
  const nextDecl: StyleDecl = { ...foundDecl };
  if (input.type === null) {
    delete nextDecl.type;
  } else {
    nextDecl.type = input.type;
  }
  return createRuntimeMutation({
    payload: [
      {
        namespace: "styles",
        patches: [{ op: "replace", path: [foundKey], value: nextDecl }],
      },
    ],
    result: { styleKey: foundKey, type: input.type },
    invalidatesNamespaces: ["styles"],
  });
};

export const syncStyleManagerMembership = <
  Result extends Record<string, unknown>,
>(
  state: Pick<BuilderState, "projectSettings">,
  mutation: BuilderRuntimeMutation<Result>,
  {
    deletedTokenIds = [],
    deletedVariables = [],
    renamedVariable,
  }: {
    deletedTokenIds?: readonly string[];
    deletedVariables?: readonly string[];
    renamedVariable?: { oldName: string; newName: string };
  }
) => {
  if (state.projectSettings?.styleManager === undefined || mutation.noop) {
    return mutation;
  }
  const current = getStyleManagerSettings(state);
  const deletedTokenSet = new Set(deletedTokenIds);
  const deletedVarSet = new Set(deletedVariables);
  let changed = false;

  const collections = current.collections.map((collection) => {
    const filtered = collection.tokenIds.filter(
      (id) => deletedTokenSet.has(id) === false
    );
    if (filtered.length !== collection.tokenIds.length) {
      changed = true;
      return { ...collection, tokenIds: filtered };
    }
    return collection;
  });

  const emptyGroupSourceIds = current.emptyGroupSourceIds?.filter(
    (id) => !deletedTokenSet.has(id)
  );
  if (emptyGroupSourceIds?.length !== current.emptyGroupSourceIds?.length) {
    changed = true;
  }
  const groups = current.groups
    .filter((group) => {
      if (deletedTokenSet.has(group.styleSourceId)) {
        changed = true;
        return false;
      }
      return true;
    })
    .map((group) => {
      let vars = group.properties.filter((v) => deletedVarSet.has(v) === false);
      if (renamedVariable !== undefined) {
        vars = vars.map((v) =>
          v === renamedVariable.oldName ? renamedVariable.newName : v
        );
      }
      vars = dedupeStrings(vars);
      if (
        vars.length !== group.properties.length ||
        vars.some((v, idx) => v !== group.properties[idx])
      ) {
        changed = true;
        return { ...group, properties: vars };
      }
      return group;
    });

  if (!changed) {
    return mutation;
  }
  return createRuntimeMutation({
    payload: [
      ...mutation.payload,
      createStyleManagerSettingsPatch(current, {
        ...current,
        collections,
        groups,
        emptyGroupSourceIds,
      }),
    ],
    result: mutation.result,
    invalidatesNamespaces: [
      ...mutation.invalidatesNamespaces,
      "projectSettings",
    ],
  });
};
