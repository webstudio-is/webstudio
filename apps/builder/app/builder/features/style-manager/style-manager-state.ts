import {
  hyphenateProperty,
  isKeyframesProperty,
  toVarFallback,
  type CssProperty,
  type StyleValue,
  type VarValue,
} from "@webstudio-is/css-engine";
import {
  ROOT_INSTANCE_ID,
  canonicalizeModeIds,
  compareModeConditionPrecedence,
  getModeConditionKey,
  type Breakpoints,
  type CssVariableType,
  type StyleDecl,
  type StyleManagerMode,
  type StyleSourceSelections,
  type StyleSources,
  type Styles,
} from "@webstudio-is/sdk";
import {
  getApplicableBreakpointIds,
  getLocalStyleSourceId,
} from "@webstudio-is/project-build/runtime";
import type { StyleValueSourceColor } from "~/shared/style-object-model";

export type ResolvedStyleManagerEntry = {
  property: CssProperty;
  value: StyleValue;
  /** Declaration defined at the exact selected (breakpoint, state, modeIds). */
  exactDecl?: StyleDecl;
  /** Winning declaration under the selected condition cascade. */
  winningDecl: StyleDecl;
  /** Source cue consistent with Webstudio Style Panel. */
  sourceColor: StyleValueSourceColor;
  /** Human-readable provenance summary (breakpoint + modes + state). */
  originLabel: string;
  type?: CssVariableType;
};

const formatOriginLabel = ({
  decl,
  breakpoints,
  modesById,
}: {
  decl: StyleDecl;
  breakpoints: Breakpoints;
  modesById: ReadonlyMap<string, StyleManagerMode>;
}): string => {
  const parts: string[] = [];
  const bp = breakpoints.get(decl.breakpointId);
  parts.push(bp?.label ?? decl.breakpointId);
  if (decl.modes && decl.modes.length > 0) {
    const modeLabels = decl.modes
      .map((id) => {
        const mode = modesById.get(id);
        return mode ? `${mode.name}=${mode.value}` : id;
      })
      .join(" + ");
    parts.push(modeLabels);
  }
  if (decl.state) {
    parts.push(decl.state);
  }
  return parts.join(" · ");
};

const isSubsetOf = (
  subset: readonly string[] | undefined,
  superset: ReadonlySet<string>
): boolean => {
  if (subset === undefined || subset.length === 0) {
    return true;
  }
  return subset.every((id) => superset.has(id));
};

/**
 * Resolve all CSS variables and ordinary CSS properties for a style source
 * (`:root` or a token ID) under the active Global Conditions
 * (breakpoint + independent modeIds + token state).
 */
export const resolveStyleSourceEntries = ({
  styleSourceId,
  styles,
  styleSources,
  styleSourceSelections,
  breakpoints,
  selectedBreakpointId,
  selectedState,
  selectedModeIds,
  modes,
}: {
  styleSourceId: string;
  styles: Styles;
  styleSources: StyleSources;
  styleSourceSelections: StyleSourceSelections;
  breakpoints: Breakpoints;
  selectedBreakpointId: string | undefined;
  selectedState: string | undefined;
  selectedModeIds: readonly string[];
  modes: readonly StyleManagerMode[];
}): {
  variables: ResolvedStyleManagerEntry[];
  properties: ResolvedStyleManagerEntry[];
} => {
  const targetSourceIds = new Set(
    styleSourceId === ROOT_INSTANCE_ID
      ? (styleSourceSelections.get(ROOT_INSTANCE_ID)?.values ?? [])
      : [styleSourceId]
  );
  if (targetSourceIds.size === 0) {
    return { variables: [], properties: [] };
  }

  const editableId =
    styleSourceId === ROOT_INSTANCE_ID
      ? getLocalStyleSourceId({
          styleSources,
          styleSourceSelection: styleSourceSelections.get(ROOT_INSTANCE_ID),
        })
      : styleSourceId;
  const sourceRank = new Map(
    Array.from(targetSourceIds, (id, index) => [id, index])
  );
  const applicableBreakpoints =
    selectedBreakpointId !== undefined
      ? getApplicableBreakpointIds(breakpoints, selectedBreakpointId)
      : Array.from(breakpoints.keys());
  const breakpointRank = new Map(
    applicableBreakpoints.map((id, index) => [id, index])
  );
  const activeModeSet = new Set(canonicalizeModeIds(selectedModeIds));
  const selectedModeKey = getModeConditionKey(selectedModeIds);
  const normalizedSelectedState =
    selectedState === undefined || selectedState === ""
      ? undefined
      : selectedState;
  const modesById = new Map(modes.map((mode) => [mode.id, mode]));

  const declsByProperty = new Map<CssProperty, StyleDecl[]>();
  for (const decl of styles.values()) {
    if (
      targetSourceIds.has(decl.styleSourceId) === false ||
      isKeyframesProperty(decl.property) ||
      decl.value.type === "keyframes"
    ) {
      continue;
    }
    const prop = hyphenateProperty(decl.property) as CssProperty;
    let list = declsByProperty.get(prop);
    if (list === undefined) {
      list = [];
      declsByProperty.set(prop, list);
    }
    list.push(decl);
  }

  const variables: ResolvedStyleManagerEntry[] = [];
  const properties: ResolvedStyleManagerEntry[] = [];

  for (const [property, decls] of declsByProperty) {
    const applicable = decls.filter((decl) => {
      if (breakpointRank.has(decl.breakpointId) === false) {
        return false;
      }
      if (isSubsetOf(decl.modes, activeModeSet) === false) {
        return false;
      }
      const declState =
        decl.state === undefined || decl.state === "" ? undefined : decl.state;
      if (declState !== undefined && declState !== normalizedSelectedState) {
        return false;
      }
      return true;
    });

    // Order applicable declarations in exact CSS cascade order:
    // state (stateless < selected state) -> breakpoint -> mode precedence
    applicable.sort((left, right) => {
      const leftHasState = left.state ? 1 : 0;
      const rightHasState = right.state ? 1 : 0;
      if (leftHasState !== rightHasState) {
        return leftHasState - rightHasState;
      }
      const leftBp = breakpointRank.get(left.breakpointId) ?? -1;
      const rightBp = breakpointRank.get(right.breakpointId) ?? -1;
      if (leftBp !== rightBp) {
        return leftBp - rightBp;
      }
      return (
        compareModeConditionPrecedence(left.modes, right.modes, modes) ||
        (sourceRank.get(left.styleSourceId) ?? 0) -
          (sourceRank.get(right.styleSourceId) ?? 0)
      );
    });

    const exactDecl = decls.find((decl) => {
      const declState =
        decl.state === undefined || decl.state === "" ? undefined : decl.state;
      return (
        decl.styleSourceId === editableId &&
        decl.breakpointId === selectedBreakpointId &&
        declState === normalizedSelectedState &&
        getModeConditionKey(decl.modes) === selectedModeKey
      );
    });

    const winningDecl = applicable.at(-1);
    if (winningDecl === undefined) {
      continue;
    }

    let sourceColor: StyleValueSourceColor = "remote";
    if (exactDecl !== undefined) {
      sourceColor = winningDecl === exactDecl ? "local" : "overwritten";
    }

    const entry: ResolvedStyleManagerEntry = {
      property,
      value: exactDecl?.value ?? winningDecl.value,
      exactDecl,
      winningDecl,
      sourceColor,
      originLabel: formatOriginLabel({
        decl: exactDecl ?? winningDecl,
        breakpoints,
        modesById,
      }),
      type: (exactDecl ?? winningDecl).type,
    };

    if (property.startsWith("--")) {
      variables.push(entry);
    } else {
      properties.push(entry);
    }
  }

  const collator = new Intl.Collator();
  variables.sort((a, b) => collator.compare(a.property, b.property));
  properties.sort((a, b) => collator.compare(a.property, b.property));

  return { variables, properties };
};

export const buildAvailableVariableOptions = (
  variables: ReadonlyMap<string, StyleValue>
): VarValue[] =>
  Array.from(variables, ([property, value]) => ({
    type: "var",
    value: property.slice(2),
    fallback: toVarFallback(value),
  }));

export const resolveVariablePreviewValue = (
  value: StyleValue,
  variablesByProp: ReadonlyMap<string, StyleValue>,
  visited = new Set<string>()
): StyleValue | undefined => {
  if (value.type !== "var") {
    return value;
  }
  const prop = `--${value.value}`;
  if (visited.has(prop)) {
    return value.fallback;
  }
  visited.add(prop);
  const target = variablesByProp.get(prop);
  if (target === undefined) {
    return value.fallback;
  }
  return resolveVariablePreviewValue(target, variablesByProp, visited);
};

export const getSelectionState = (
  ids: readonly string[],
  selected: ReadonlySet<string>
) => {
  if (!ids.some((id) => selected.has(id))) {
    return false;
  }
  return ids.every((id) => selected.has(id)) ? true : "indeterminate";
};

export const resolveDeclarationDraft = (
  draft: { name: string; variable: boolean },
  entries: ReturnType<typeof resolveStyleSourceEntries>
) => {
  const name = draft.name.trim();
  const property =
    draft.variable && !name.startsWith("--")
      ? `--${name}`
      : hyphenateProperty(name);
  const candidates = draft.variable ? entries.variables : entries.properties;
  const duplicate = candidates.some(
    (entry) => entry.property === property && entry.exactDecl !== undefined
  );
  return { property, duplicate };
};
