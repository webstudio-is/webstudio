import {
  evaluateReducedMotionMediaCondition,
  getKeyframesName,
  hasActiveAnimationValue,
  hasAnyAnimationValue,
  hyphenateProperty,
  isAnimationMotionProperty,
  isKeyframesProperty,
  isStatelessKeyframesState,
  isValidKeyframesName,
  type StyleValue,
} from "@webstudio-is/css-engine";
import { ROOT_INSTANCE_ID } from "./instances-utils";
import type { Breakpoint } from "./schema/breakpoints";
import { getStyleDeclKey, type StyleDecl } from "./schema/styles";
import type { StyleSource } from "./schema/style-sources";
import type { StyleSourceSelection } from "./schema/style-source-selections";

export const REDUCED_MOTION_MEDIA_CONDITION =
  "(prefers-reduced-motion: reduce)" as const;

const isBaseBreakpoint = (breakpoint: Breakpoint): boolean =>
  breakpoint.minWidth === undefined &&
  breakpoint.maxWidth === undefined &&
  breakpoint.condition === undefined;

const isAnimationNameCoveredByKeyframes = (
  value: StyleValue,
  overriddenKeyframeNames: ReadonlySet<string>
): boolean => {
  if (overriddenKeyframeNames.size === 0) {
    return false;
  }
  const items =
    value.type === "layers"
      ? value.value.filter((item) => item.hidden !== true)
      : [value];
  let matched = false;
  for (const item of items) {
    if (item.type !== "keyword" && item.type !== "unparsed") {
      return false;
    }
    for (const part of item.value.split(",")) {
      const name = part.trim();
      if (name === "" || name.toLowerCase() === "none") {
        continue;
      }
      if (
        isValidKeyframesName(name) === false ||
        overriddenKeyframeNames.has(name) === false
      ) {
        return false;
      }
      matched = true;
    }
  }
  return matched;
};

const addToSetMap = (
  map: Map<string, Set<string>>,
  key: string,
  item: string
) => {
  let set = map.get(key);
  if (set === undefined) {
    set = new Set();
    map.set(key, set);
  }
  set.add(item);
};

export type ReducedMotionIndex = {
  animatedStatesByStyleSourceId: Map<string, Set<string>>;
  explicitReducedMotionStatesByStyleSourceId: Map<string, Set<string>>;
  pureReducedMotionBreakpointIds: Set<string>;
  tagStyleIdByTag: Map<string, string>;
};

export const buildReducedMotionIndex = ({
  breakpoints,
  styles,
  styleSources,
  styleSourceSelections,
}: {
  breakpoints: Iterable<Breakpoint>;
  styles: Iterable<StyleDecl>;
  styleSources: Iterable<StyleSource>;
  styleSourceSelections?: Iterable<StyleSourceSelection>;
}): ReducedMotionIndex => {
  const unconditionalReducedMotionBreakpointIds = new Set<string>();
  const pureReducedMotionBreakpointIds = new Set<string>();
  const noPreferenceBreakpointIds = new Set<string>();

  for (const breakpoint of breakpoints) {
    if (isBaseBreakpoint(breakpoint)) {
      continue;
    }
    const { kind } = evaluateReducedMotionMediaCondition(breakpoint.condition);
    if (kind === "reduce-unconditional") {
      unconditionalReducedMotionBreakpointIds.add(breakpoint.id);
      pureReducedMotionBreakpointIds.add(breakpoint.id);
    } else if (kind === "reduce-conditional") {
      pureReducedMotionBreakpointIds.add(breakpoint.id);
    } else if (kind === "no-preference") {
      noPreferenceBreakpointIds.add(breakpoint.id);
    }
  }

  const tagStyleIdByTag = new Map<string, string>();
  const localStyleSourceIds = new Set<string>();
  for (const source of styleSources) {
    if (source.type === "tag") {
      tagStyleIdByTag.set(source.tag, source.id);
    } else if (source.type === "local") {
      localStyleSourceIds.add(source.id);
    }
  }

  const rootLocalStyleSourceIds = new Set<string>();
  if (styleSourceSelections !== undefined) {
    for (const selection of styleSourceSelections) {
      if (selection.instanceId !== ROOT_INSTANCE_ID) {
        continue;
      }
      for (const id of selection.values) {
        if (localStyleSourceIds.has(id)) {
          rootLocalStyleSourceIds.add(id);
        }
      }
    }
  }

  const styleList = Array.from(styles);
  const unconditionalReducedMotionKeyframeDecls = new Map<string, StyleDecl>();
  if (
    rootLocalStyleSourceIds.size > 0 &&
    unconditionalReducedMotionBreakpointIds.size > 0
  ) {
    for (const styleDecl of styleList) {
      if (
        rootLocalStyleSourceIds.has(styleDecl.styleSourceId) &&
        unconditionalReducedMotionBreakpointIds.has(styleDecl.breakpointId) &&
        isStatelessKeyframesState(styleDecl.state) &&
        isKeyframesProperty(styleDecl.property) &&
        styleDecl.value.type === "keyframes"
      ) {
        unconditionalReducedMotionKeyframeDecls.set(
          getStyleDeclKey(styleDecl),
          styleDecl
        );
      }
    }
  }
  const unconditionalReducedMotionKeyframeNames = new Set<string>();
  for (const styleDecl of unconditionalReducedMotionKeyframeDecls.values()) {
    if (
      isKeyframesProperty(styleDecl.property) &&
      styleDecl.value.hidden !== true
    ) {
      const name = getKeyframesName(styleDecl.property);
      if (isValidKeyframesName(name)) {
        unconditionalReducedMotionKeyframeNames.add(name);
      }
    }
  }

  const animatedStatesByStyleSourceId = new Map<string, Set<string>>();
  const explicitReducedMotionStatesByStyleSourceId = new Map<
    string,
    Set<string>
  >();

  for (const styleDecl of styleList) {
    if (isAnimationMotionProperty(styleDecl.property) === false) {
      continue;
    }

    const state = styleDecl.state ?? "";
    if (unconditionalReducedMotionBreakpointIds.has(styleDecl.breakpointId)) {
      if (hasAnyAnimationValue(styleDecl.value)) {
        addToSetMap(
          explicitReducedMotionStatesByStyleSourceId,
          styleDecl.styleSourceId,
          state
        );
      }
      continue;
    }

    // Conditional pure reduced-motion breakpoints (e.g. min-width + reduce)
    // only match under reduced motion: they neither trigger automatic reduction
    // nor suppress automatic reduction for widths where they do not match.
    if (pureReducedMotionBreakpointIds.has(styleDecl.breakpointId)) {
      continue;
    }

    if (noPreferenceBreakpointIds.has(styleDecl.breakpointId)) {
      continue;
    }

    if (hasActiveAnimationValue(styleDecl.value)) {
      const isCoveredByRootKeyframe =
        hyphenateProperty(styleDecl.property) === "animation-name" &&
        isAnimationNameCoveredByKeyframes(
          styleDecl.value,
          unconditionalReducedMotionKeyframeNames
        );
      if (isCoveredByRootKeyframe === false) {
        addToSetMap(
          animatedStatesByStyleSourceId,
          styleDecl.styleSourceId,
          state
        );
      }
    }
  }

  return {
    animatedStatesByStyleSourceId,
    explicitReducedMotionStatesByStyleSourceId,
    pureReducedMotionBreakpointIds,
    tagStyleIdByTag,
  };
};

export const getTagReducedMotionStates = (
  index: ReducedMotionIndex,
  tagStyleSourceId: string
): string[] => {
  const animatedStates =
    index.animatedStatesByStyleSourceId.get(tagStyleSourceId);
  if (animatedStates === undefined || animatedStates.size === 0) {
    return [];
  }
  const explicitStates =
    index.explicitReducedMotionStatesByStyleSourceId.get(tagStyleSourceId);
  const states: string[] = [];
  for (const state of animatedStates) {
    if (explicitStates?.has(state)) {
      continue;
    }
    states.push(state);
  }
  return states;
};

export const getInstanceReducedMotionStates = ({
  index,
  styleSourceIds,
}: {
  index: ReducedMotionIndex;
  styleSourceIds: readonly string[];
}): string[] => {
  // Only explicit reduced-motion declarations on instance style sources
  // (tokens/local) can override animations on those sources. Tag rules have
  // lower selector specificity and cannot override local/token animations.
  const instanceExplicitStates = new Set<string>();
  for (const styleSourceId of styleSourceIds) {
    for (const state of index.explicitReducedMotionStatesByStyleSourceId.get(
      styleSourceId
    ) ?? []) {
      instanceExplicitStates.add(state);
    }
  }

  const instanceStates = new Set<string>();
  for (const styleSourceId of styleSourceIds) {
    for (const state of index.animatedStatesByStyleSourceId.get(
      styleSourceId
    ) ?? []) {
      if (instanceExplicitStates.has(state) === false) {
        instanceStates.add(state);
      }
    }
  }

  return Array.from(instanceStates);
};
