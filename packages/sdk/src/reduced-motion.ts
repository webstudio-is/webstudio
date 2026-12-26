import {
  evaluateReducedMotionMediaCondition,
  getKeyframesName,
  hasActiveAnimationValue,
  hasAnyAnimationValue,
  hyphenateProperty,
  isAnimationMotionProperty,
  isAnimationProperty,
  isKeyframesProperty,
  isReducedMotionMediaCondition,
  isStatelessKeyframesState,
  isValidKeyframesName,
  parseAnimationNameList,
  type NestingRule,
  type StyleSheetRegular,
  type StyleValue,
} from "@webstudio-is/css-engine";
import { ROOT_INSTANCE_ID } from "./instances-utils";
import type { Breakpoint } from "./schema/breakpoints";
import { getStyleDeclKey, type StyleDecl } from "./schema/styles";
import type { StyleSource } from "./schema/style-sources";
import type { StyleSourceSelection } from "./schema/style-source-selections";

export const REDUCED_MOTION_MEDIA_CONDITION =
  "(prefers-reduced-motion: reduce)" as const;

export const REDUCED_MOTION_BREAKPOINT_ID = "__ws_reduced_motion__";

const ANIMATION_NONE_VALUE = { type: "keyword", value: "none" } as const;

export const addReducedMotionNoneRule = (
  sheet: StyleSheetRegular,
  selector: string,
  states: readonly string[],
  descendantSuffix?: string
): NestingRule | undefined => {
  if (states.length === 0) {
    return undefined;
  }
  const rule = sheet.addNestingRule(selector, descendantSuffix);
  for (const state of states) {
    rule.setDeclaration({
      breakpoint: REDUCED_MOTION_BREAKPOINT_ID,
      selector: state,
      property: "animation-name",
      value: ANIMATION_NONE_VALUE,
    });
  }
  return rule;
};

export const getPureReducedMotionBreakpointIds = (
  breakpoints: Iterable<Pick<Breakpoint, "id" | "condition">>
): Set<Breakpoint["id"]> => {
  const ids = new Set<Breakpoint["id"]>();
  for (const breakpoint of breakpoints) {
    if (isReducedMotionMediaCondition(breakpoint.condition)) {
      ids.add(breakpoint.id);
    }
  }
  return ids;
};

export const isExplicitReducedMotionStyleDecl = (
  styleDecl: Pick<StyleDecl, "breakpointId" | "property">,
  pureReducedMotionBreakpointIds: ReadonlySet<Breakpoint["id"]>
): boolean =>
  pureReducedMotionBreakpointIds.has(styleDecl.breakpointId) &&
  isAnimationProperty(styleDecl.property);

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
    const parsedNames = parseAnimationNameList(item.value);
    if (parsedNames === undefined) {
      return false;
    }
    for (const name of parsedNames) {
      if (overriddenKeyframeNames.has(name) === false) {
        return false;
      }
      matched = true;
    }
  }
  return matched;
};

type MotionDeclEntry = {
  breakpointId: string;
  state: string;
  hidden: boolean;
  outcome: "animated" | "explicit" | "none";
};

const getMotionScopeKey = (breakpointId: string, state: string): string =>
  `${breakpointId}\0${state}`;

const getMotionDeclKey = (
  breakpointId: string,
  state: string,
  property: string
): string => `${breakpointId}\0${state}\0${property}`;

export type ReducedMotionIndex = {
  motionEntriesByStyleSourceId: Map<string, Map<string, MotionDeclEntry>>;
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
    if (breakpoint.condition === undefined) {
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

  const unconditionalReducedMotionKeyframeNames = new Set<string>();
  const needsKeyframePrepass =
    rootLocalStyleSourceIds.size > 0 &&
    unconditionalReducedMotionBreakpointIds.size > 0;
  const iterableStyles = needsKeyframePrepass ? Array.from(styles) : styles;
  if (needsKeyframePrepass) {
    const unconditionalReducedMotionKeyframeDecls = new Map<
      string,
      { name: string; hidden: boolean }
    >();
    for (const styleDecl of iterableStyles) {
      if (
        rootLocalStyleSourceIds.has(styleDecl.styleSourceId) &&
        unconditionalReducedMotionBreakpointIds.has(styleDecl.breakpointId) &&
        isStatelessKeyframesState(styleDecl.state) &&
        isKeyframesProperty(styleDecl.property) &&
        styleDecl.value.type === "keyframes"
      ) {
        const name = getKeyframesName(styleDecl.property);
        if (isValidKeyframesName(name)) {
          unconditionalReducedMotionKeyframeDecls.set(
            getStyleDeclKey(styleDecl),
            { name, hidden: styleDecl.value.hidden === true }
          );
        }
      }
    }
    for (const {
      name,
      hidden,
    } of unconditionalReducedMotionKeyframeDecls.values()) {
      if (hidden === false) {
        unconditionalReducedMotionKeyframeNames.add(name);
      }
    }
  }

  // Classify and deduplicate motion declarations per style source by
  // (breakpoint, state, property) so later entries (e.g. Canvas ephemeral
  // previews) override earlier ones.
  const motionEntriesByStyleSourceId = new Map<
    string,
    Map<string, MotionDeclEntry>
  >();
  for (const styleDecl of iterableStyles) {
    if (
      isKeyframesProperty(styleDecl.property) ||
      isAnimationMotionProperty(styleDecl.property) === false
    ) {
      continue;
    }
    const property = hyphenateProperty(styleDecl.property);
    let outcome: MotionDeclEntry["outcome"] = "none";
    if (unconditionalReducedMotionBreakpointIds.has(styleDecl.breakpointId)) {
      if (hasAnyAnimationValue(styleDecl.value)) {
        outcome = "explicit";
      }
    } else if (
      // Conditional pure reduced-motion breakpoints (e.g. min-width + reduce)
      // only match under reduced motion: they neither trigger automatic reduction
      // nor suppress automatic reduction for widths where they do not match.
      pureReducedMotionBreakpointIds.has(styleDecl.breakpointId) === false &&
      noPreferenceBreakpointIds.has(styleDecl.breakpointId) === false &&
      hasActiveAnimationValue(styleDecl.value) &&
      (property === "animation-name" &&
        isAnimationNameCoveredByKeyframes(
          styleDecl.value,
          unconditionalReducedMotionKeyframeNames
        )) === false
    ) {
      outcome = "animated";
    }
    let sourceEntries = motionEntriesByStyleSourceId.get(
      styleDecl.styleSourceId
    );
    if (sourceEntries === undefined) {
      sourceEntries = new Map();
      motionEntriesByStyleSourceId.set(styleDecl.styleSourceId, sourceEntries);
    }
    const state = styleDecl.state ?? "";
    sourceEntries.set(
      getMotionDeclKey(styleDecl.breakpointId, state, property),
      {
        breakpointId: styleDecl.breakpointId,
        state,
        hidden: styleDecl.value.hidden === true,
        outcome,
      }
    );
  }

  return {
    motionEntriesByStyleSourceId,
    pureReducedMotionBreakpointIds,
    tagStyleIdByTag,
  };
};

export const getInstanceReducedMotionStates = ({
  index,
  styleSourceIds,
}: {
  index: ReducedMotionIndex;
  styleSourceIds: readonly string[];
}): string[] => {
  // Merge declarations in mixin cascade order (later style source wins for
  // the same breakpoint, state, and property) matching NestingRule.
  // Only explicit reduced-motion declarations on the passed style sources can
  // override animations on those sources; tag rules stay lower specificity.
  let effectiveEntries: Map<string, MotionDeclEntry> | undefined;
  if (styleSourceIds.length === 1) {
    effectiveEntries = index.motionEntriesByStyleSourceId.get(
      styleSourceIds[0]
    );
  } else {
    for (const styleSourceId of styleSourceIds) {
      const sourceEntries =
        index.motionEntriesByStyleSourceId.get(styleSourceId);
      if (sourceEntries === undefined) {
        continue;
      }
      effectiveEntries ??= new Map();
      // A later style source's non-hidden `animation` or `animation-name`
      // overrides an earlier style source's motion declaration on the same
      // (breakpoint, state) even when one uses shorthand and the other longhand.
      const overriddenScopes = new Set<string>();
      for (const entry of sourceEntries.values()) {
        if (entry.hidden === false) {
          overriddenScopes.add(
            getMotionScopeKey(entry.breakpointId, entry.state)
          );
        }
      }
      if (overriddenScopes.size > 0) {
        for (const [existingKey, existingEntry] of effectiveEntries) {
          if (
            overriddenScopes.has(
              getMotionScopeKey(existingEntry.breakpointId, existingEntry.state)
            )
          ) {
            effectiveEntries.delete(existingKey);
          }
        }
      }
      for (const [key, entry] of sourceEntries) {
        effectiveEntries.set(key, entry);
      }
    }
  }
  if (effectiveEntries === undefined || effectiveEntries.size === 0) {
    return [];
  }
  const animatedStates = new Set<string>();
  const explicitStates = new Set<string>();
  for (const { state, outcome } of effectiveEntries.values()) {
    if (outcome === "explicit") {
      explicitStates.add(state);
    } else if (outcome === "animated") {
      animatedStates.add(state);
    }
  }
  const states: string[] = [];
  for (const state of animatedStates) {
    if (explicitStates.has(state) === false) {
      states.push(state);
    }
  }
  return states;
};
