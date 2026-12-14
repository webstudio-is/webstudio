import { parseMediaCondition, validateSelector } from "@webstudio-is/css-data";
import {
  getKeyframesName,
  isKeyframesProperty,
} from "@webstudio-is/css-engine";
import { ROOT_INSTANCE_ID } from "./instances-utils";
import type { Breakpoint } from "./schema/breakpoints";
import type { Instance } from "./schema/instances";
import type { StyleDecl } from "./schema/styles";
import type { StyleSourceSelection } from "./schema/style-source-selections";
import { getTagFromStyleId, type StyleSource } from "./schema/style-sources";

export type KeyframeScopeContext = {
  breakpointId: string;
  state?: string;
};

export type KeyframeScopeInput = {
  instances: Map<string, Pick<Instance, "id" | "children">>;
  breakpoints: ReadonlyMap<string, Breakpoint>;
  styleSources: Map<string, StyleSource>;
  styleSourceSelections: Map<
    string,
    Pick<StyleSourceSelection, "instanceId" | "values">
  >;
  styles: Iterable<StyleDecl>;
  getInstanceTag: (instanceId: string) => string | undefined;
};

export type KeyframeScopeResolver = {
  getForInstance: (
    instanceId: string,
    context: KeyframeScopeContext
  ) => ReadonlySet<string>;
  getForTag: (
    tag: string,
    context: KeyframeScopeContext
  ) => ReadonlySet<string>;
};

const isBaseBreakpoint = (breakpoint: Breakpoint): boolean =>
  breakpoint.minWidth === undefined &&
  breakpoint.maxWidth === undefined &&
  breakpoint.condition === undefined;

/**
 * Returns true iff CSS custom properties declared at `defBreakpointId`
 * are guaranteed to apply whenever `targetBreakpointId` matches.
 * Used for authoring suggestions where only currently active definitions apply.
 */
export const doesBreakpointApplyTo = (
  defBreakpointId: string,
  targetBreakpointId: string,
  breakpoints: ReadonlyMap<string, Breakpoint>
): boolean => {
  if (defBreakpointId === targetBreakpointId) {
    return true;
  }
  const defBp = breakpoints.get(defBreakpointId);
  if (defBp === undefined) {
    return false;
  }
  if (isBaseBreakpoint(defBp)) {
    return true;
  }
  const targetBp = breakpoints.get(targetBreakpointId);
  if (targetBp === undefined) {
    return false;
  }
  if (defBp.condition !== undefined) {
    return (
      targetBp.condition !== undefined &&
      defBp.condition.trim() === targetBp.condition.trim()
    );
  }
  if (targetBp.condition !== undefined) {
    return false;
  }
  if (
    defBp.minWidth !== undefined &&
    (targetBp.minWidth === undefined || targetBp.minWidth < defBp.minWidth)
  ) {
    return false;
  }
  if (
    defBp.maxWidth !== undefined &&
    (targetBp.maxWidth === undefined || targetBp.maxWidth > defBp.maxWidth)
  ) {
    return false;
  }
  return true;
};

/**
 * Returns true iff `defBreakpointId` and `targetBreakpointId` can match
 * simultaneously at runtime (non-disjoint media queries).
 * Used for CSS generation so a base `animation` declaration binds via
 * `var(--ws-kf-name, name)` when a scoped keyframe is set under a narrower
 * media query, falling back cleanly when that media query does not match.
 */
export const canBreakpointsOverlap = (
  defBreakpointId: string,
  targetBreakpointId: string,
  breakpoints: ReadonlyMap<string, Breakpoint>
): boolean => {
  if (defBreakpointId === targetBreakpointId) {
    return true;
  }
  const defBp = breakpoints.get(defBreakpointId);
  const targetBp = breakpoints.get(targetBreakpointId);
  if (defBp === undefined || targetBp === undefined) {
    return false;
  }
  if (isBaseBreakpoint(defBp) || isBaseBreakpoint(targetBp)) {
    return true;
  }
  if (defBp.condition !== undefined && targetBp.condition !== undefined) {
    const defCond = parseMediaCondition(defBp.condition);
    const targetCond = parseMediaCondition(targetBp.condition);
    if (
      defCond !== undefined &&
      targetCond !== undefined &&
      defCond.feature === targetCond.feature &&
      defCond.value !== targetCond.value
    ) {
      return false;
    }
    return true;
  }
  if (defBp.condition !== undefined || targetBp.condition !== undefined) {
    // Orthogonal width vs condition media queries can match simultaneously
    return true;
  }
  const defMin = defBp.minWidth ?? Number.NEGATIVE_INFINITY;
  const defMax = defBp.maxWidth ?? Number.POSITIVE_INFINITY;
  const targetMin = targetBp.minWidth ?? Number.NEGATIVE_INFINITY;
  const targetMax = targetBp.maxWidth ?? Number.POSITIVE_INFINITY;
  return Math.max(defMin, targetMin) <= Math.min(defMax, targetMax);
};

type ParsedStateInfo = {
  raw: string;
  descendantTag?: string;
  hasDescendantCombinator: boolean;
  pseudoElement?: string;
};

const parseStateInfo = (state: string): ParsedStateInfo => {
  if (state === "") {
    return { raw: "", hasDescendantCombinator: false };
  }
  const validation = validateSelector(state);
  if (validation.success === false) {
    return {
      raw: state,
      hasDescendantCombinator: state.startsWith(" "),
    };
  }
  if (validation.type === "tag") {
    return {
      raw: state,
      descendantTag: validation.tag.toLowerCase(),
      hasDescendantCombinator: true,
      pseudoElement: validation.pseudoElement,
    };
  }
  return {
    raw: state,
    hasDescendantCombinator:
      state.startsWith(" ") || validation.descendant !== "",
    pseudoElement: validation.pseudoElement,
  };
};

type KeyframeDefinitionEntry = {
  name: string;
  breakpointId: string;
  state: ParsedStateInfo;
};

const addToArrayMap = <T>(
  map: Map<string, T[]>,
  key: string,
  value: T
): void => {
  let list = map.get(key);
  if (list === undefined) {
    list = [];
    map.set(key, list);
  }
  list.push(value);
};

/**
 * Returns true iff a keyframe custom property defined at `def` on an element
 * can apply at runtime to an animation declaration at `target` on the same element.
 */
const canSelfStateOverlap = (
  def: ParsedStateInfo,
  target: ParsedStateInfo
): boolean => {
  if (def.raw === "" || def.raw === target.raw) {
    return true;
  }
  if (def.hasDescendantCombinator) {
    if (target.hasDescendantCombinator === false) {
      return false;
    }
    if (def.descendantTag !== undefined && target.descendantTag !== undefined) {
      if (def.descendantTag !== target.descendantTag) {
        return false;
      }
      return (
        def.pseudoElement === undefined ||
        target.pseudoElement === def.pseudoElement
      );
    }
    return false;
  }
  if (def.pseudoElement !== undefined) {
    // A custom property defined on ::before/::after only applies to that same pseudo-element
    return (
      target.hasDescendantCombinator === false &&
      target.pseudoElement === def.pseudoElement
    );
  }
  // Element pseudo-class or attribute state (e.g. :hover, :focus, [data-open])
  // can match at runtime while base, other pseudo-classes, pseudo-elements, or
  // descendant rules on the same element apply.
  return true;
};

/**
 * Returns true iff a keyframe custom property defined at `def` on an ancestor
 * can inherit at runtime to an animation declaration at `target` on a descendant.
 */
const canAncestorStateOverlap = (
  def: ParsedStateInfo,
  targetNodeTag: string | undefined,
  descendantTagsSeen: ReadonlySet<string>,
  target: ParsedStateInfo
): boolean => {
  if (def.raw === "") {
    return true;
  }
  if (def.pseudoElement !== undefined) {
    if (def.descendantTag !== undefined) {
      return (
        targetNodeTag === def.descendantTag &&
        target.hasDescendantCombinator === false &&
        target.pseudoElement === def.pseudoElement
      );
    }
    // Ancestor pseudo-elements (e.g. parent::before) cannot have DOM descendants
    return false;
  }
  if (def.descendantTag !== undefined) {
    return descendantTagsSeen.has(def.descendantTag);
  }
  // Ancestor pseudo-class, attribute, or descendant state (e.g. parent:hover)
  // sets a custom property that inherits to descendants while active.
  return true;
};

/**
 * Resolves which authored `@keyframes` names can be observed in a given instance
 * or tag rule's CSS custom-property scope (`--ws-kf-<name>` inheritance chain)
 * at runtime for a specific declaration breakpoint and state context.
 */
export const createKeyframeScopeResolver = ({
  instances,
  breakpoints,
  styleSources,
  styleSourceSelections,
  styles,
  getInstanceTag,
}: KeyframeScopeInput): KeyframeScopeResolver => {
  const entriesBySource = new Map<string, KeyframeDefinitionEntry[]>();
  const tagStyleIdByTag = new Map<string, string>();
  const stateInfoCache = new Map<string, ParsedStateInfo>();
  const getStateInfo = (state: string): ParsedStateInfo => {
    let info = stateInfoCache.get(state);
    if (info === undefined) {
      info = parseStateInfo(state);
      stateInfoCache.set(state, info);
    }
    return info;
  };

  for (const source of styleSources.values()) {
    if (source.type === "tag") {
      tagStyleIdByTag.set(source.tag.toLowerCase(), source.id);
    }
  }

  for (const styleDecl of styles) {
    if (
      isKeyframesProperty(styleDecl.property) === false ||
      styleDecl.value.type !== "keyframes" ||
      styleDecl.value.hidden === true
    ) {
      continue;
    }
    if (styleSources.has(styleDecl.styleSourceId) === false) {
      const inferredTag = getTagFromStyleId(styleDecl.styleSourceId);
      if (inferredTag !== undefined) {
        tagStyleIdByTag.set(inferredTag.toLowerCase(), styleDecl.styleSourceId);
      }
    }
    addToArrayMap(entriesBySource, styleDecl.styleSourceId, {
      name: getKeyframesName(styleDecl.property),
      breakpointId: styleDecl.breakpointId,
      state: getStateInfo(styleDecl.state ?? ""),
    });
  }

  const parentIdsByInstanceId = new Map<string, string[]>();
  const instanceIdsByTag = new Map<string, string[]>();
  for (const instance of instances.values()) {
    const tag = getInstanceTag(instance.id)?.toLowerCase();
    if (tag !== undefined) {
      addToArrayMap(instanceIdsByTag, tag, instance.id);
    }
    for (const child of instance.children) {
      if (child.type === "id") {
        addToArrayMap(parentIdsByInstanceId, child.value, instance.id);
      }
    }
  }

  const getStyleSourceIdsForNode = (
    nodeId: string,
    nodeTag: string | undefined
  ): string[] => {
    const result: string[] = [];
    const selection = styleSourceSelections.get(nodeId);
    if (selection !== undefined) {
      for (const id of selection.values) {
        result.push(id);
      }
    }
    if (nodeTag !== undefined) {
      const tagStyleId = tagStyleIdByTag.get(nodeTag);
      if (tagStyleId !== undefined) {
        result.push(tagStyleId);
      }
    }
    return result;
  };

  const addNodeKeyframes = ({
    target,
    nodeId,
    nodeTag,
    hasStrictDescendant,
    targetNodeTag,
    descendantTagsSeen,
    targetBreakpointId,
    targetStateInfo,
  }: {
    target: Set<string>;
    nodeId: string;
    nodeTag: string | undefined;
    hasStrictDescendant: boolean;
    targetNodeTag: string | undefined;
    descendantTagsSeen: ReadonlySet<string>;
    targetBreakpointId: string;
    targetStateInfo: ParsedStateInfo;
  }) => {
    for (const sourceId of getStyleSourceIdsForNode(nodeId, nodeTag)) {
      const entries = entriesBySource.get(sourceId);
      if (entries === undefined) {
        continue;
      }
      for (const entry of entries) {
        if (
          canBreakpointsOverlap(
            entry.breakpointId,
            targetBreakpointId,
            breakpoints
          ) === false
        ) {
          continue;
        }
        const stateMatches = hasStrictDescendant
          ? canAncestorStateOverlap(
              entry.state,
              targetNodeTag,
              descendantTagsSeen,
              targetStateInfo
            )
          : canSelfStateOverlap(entry.state, targetStateInfo);
        if (stateMatches) {
          target.add(entry.name);
        }
      }
    }
  };

  const instanceCache = new Map<string, ReadonlySet<string>>();

  const resolveChain = (
    nodeId: string,
    targetNodeTag: string | undefined,
    descendantTagsSeen: ReadonlySet<string>,
    hasStrictDescendant: boolean,
    targetBreakpointId: string,
    targetStateInfo: ParsedStateInfo,
    visited: Set<string>
  ): Set<string> => {
    const result = new Set<string>();
    const nodeTag =
      nodeId === ROOT_INSTANCE_ID
        ? "html"
        : getInstanceTag(nodeId)?.toLowerCase();

    addNodeKeyframes({
      target: result,
      nodeId,
      nodeTag,
      hasStrictDescendant,
      targetNodeTag,
      descendantTagsSeen,
      targetBreakpointId,
      targetStateInfo,
    });

    if (nodeId === ROOT_INSTANCE_ID) {
      return result;
    }

    const nextDescendantTags = new Set(descendantTagsSeen);
    if (nodeTag !== undefined) {
      nextDescendantTags.add(nodeTag);
    }

    const parents = (parentIdsByInstanceId.get(nodeId) ?? []).filter(
      (parentId) => visited.has(parentId) === false
    );

    if (parents.length === 0) {
      addNodeKeyframes({
        target: result,
        nodeId: ROOT_INSTANCE_ID,
        nodeTag: "html",
        hasStrictDescendant: true,
        targetNodeTag,
        descendantTagsSeen: nextDescendantTags,
        targetBreakpointId,
        targetStateInfo,
      });
      return result;
    }

    for (const parentId of parents) {
      visited.add(parentId);
      const inherited = resolveChain(
        parentId,
        targetNodeTag,
        nextDescendantTags,
        true,
        targetBreakpointId,
        targetStateInfo,
        visited
      );
      visited.delete(parentId);
      for (const name of inherited) {
        result.add(name);
      }
    }
    return result;
  };

  const getForInstance = (
    instanceId: string,
    context: KeyframeScopeContext
  ): ReadonlySet<string> => {
    const targetState = context.state ?? "";
    const cacheKey = `${instanceId}\0${context.breakpointId}\0${targetState}`;
    const cached = instanceCache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }
    const targetNodeTag =
      instanceId === ROOT_INSTANCE_ID
        ? "html"
        : getInstanceTag(instanceId)?.toLowerCase();
    const resolved = resolveChain(
      instanceId,
      targetNodeTag,
      new Set(),
      false,
      context.breakpointId,
      getStateInfo(targetState),
      new Set([instanceId])
    );
    instanceCache.set(cacheKey, resolved);
    return resolved;
  };

  const tagCache = new Map<string, ReadonlySet<string>>();

  const getForTag = (
    tag: string,
    context: KeyframeScopeContext
  ): ReadonlySet<string> => {
    const normalizedTag = tag.toLowerCase();
    const targetState = context.state ?? "";
    const cacheKey = `${normalizedTag}\0${context.breakpointId}\0${targetState}`;
    const cached = tagCache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }
    const targetStateInfo = getStateInfo(targetState);
    const result = new Set<string>();
    addNodeKeyframes({
      target: result,
      nodeId: ROOT_INSTANCE_ID,
      nodeTag: "html",
      hasStrictDescendant: normalizedTag !== "html",
      targetNodeTag: normalizedTag,
      descendantTagsSeen:
        normalizedTag === "html" ? new Set() : new Set([normalizedTag]),
      targetBreakpointId: context.breakpointId,
      targetStateInfo,
    });
    const tagStyleId = tagStyleIdByTag.get(normalizedTag);
    if (tagStyleId !== undefined) {
      const entries = entriesBySource.get(tagStyleId);
      if (entries !== undefined) {
        for (const entry of entries) {
          if (
            canBreakpointsOverlap(
              entry.breakpointId,
              context.breakpointId,
              breakpoints
            ) &&
            canSelfStateOverlap(entry.state, targetStateInfo)
          ) {
            result.add(entry.name);
          }
        }
      }
    }
    const matchingInstances = instanceIdsByTag.get(normalizedTag);
    if (matchingInstances !== undefined) {
      for (const id of matchingInstances) {
        for (const name of getForInstance(id, context)) {
          result.add(name);
        }
      }
    }
    tagCache.set(cacheKey, result);
    return result;
  };

  return {
    getForInstance,
    getForTag,
  };
};
