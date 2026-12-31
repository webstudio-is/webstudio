import type { StyleValue } from "../schema";
import { isKeyframesProperty, parseAnimationNameList } from "./keyframes";
import {
  parseMediaQueryCondition,
  serializeMediaFeature,
  type MediaConditionNode,
  type MediaQueryNode,
} from "./media-query";
import type { MediaRuleOptions } from "./rules";
import { hyphenateProperty } from "./to-property";
import { toValue } from "./to-value";

export const isAnimationMotionProperty = (property: string): boolean => {
  if (isKeyframesProperty(property)) {
    return false;
  }
  const hyphenated: string = hyphenateProperty(property);
  return hyphenated === "animation-name" || hyphenated === "animation";
};

export const isAnimationProperty = (property: string): boolean => {
  if (isKeyframesProperty(property)) {
    return false;
  }
  const hyphenated: string = hyphenateProperty(property);
  return hyphenated === "animation" || hyphenated.startsWith("animation-");
};

export const hasActiveAnimationValue = (value: StyleValue): boolean => {
  if (value.hidden === true) {
    return false;
  }
  const serialized = toValue(value).trim();
  if (serialized === "") {
    return false;
  }
  const uncommentedLower = serialized
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .trim()
    .toLowerCase();
  if (uncommentedLower === "initial" || uncommentedLower === "unset") {
    return false;
  }
  const parsedNames = parseAnimationNameList(serialized);
  if (parsedNames !== undefined) {
    return parsedNames.length > 0;
  }
  return serialized
    .split(",")
    .some((layer) => layer.trim().toLowerCase() !== "none");
};

export const hasAnyAnimationValue = (value: StyleValue): boolean => {
  if (value.hidden === true) {
    return false;
  }
  return toValue(value).trim() !== "";
};

export type ReducedMotionMode = "reduce" | "no-preference";
export type ReducedMotionTruth = true | false | "unknown";

export type ReducedMotionMediaConditionKind =
  | "none"
  | "reduce-unconditional"
  | "reduce-conditional"
  | "no-preference"
  | "mixed";

export type ReducedMotionMediaEvaluation = {
  mentionsReducedMotion: boolean;
  whenReduce: ReducedMotionTruth;
  whenNoPreference: ReducedMotionTruth;
  kind: ReducedMotionMediaConditionKind;
};

type SimulatedFeature = {
  name: string;
  value: string;
  // A bare (prefers-reduced-motion) means reduce. Other bare features remain unresolved.
  bareValue?: string;
};

const reducedMotionFeature = (mode: ReducedMotionMode): SimulatedFeature => ({
  name: "prefers-reduced-motion",
  value: mode,
  bareValue: "reduce",
});

type Expression = { text: string; needsParens: boolean };
const wrapParens = (expr: Expression) =>
  expr.needsParens ? `(${expr.text})` : expr.text;

const evaluateMediaQueryList = (
  queries: readonly MediaQueryNode[],
  feature: SimulatedFeature
) => {
  let mentionsTarget = false;

  const evaluateCondition = (
    node: MediaConditionNode
  ): boolean | Expression => {
    if (node.type === "feature") {
      if (node.name.toLowerCase() === feature.name) {
        mentionsTarget = true;
        const value = node.value?.trim().toLowerCase() ?? feature.bareValue;
        if (value !== undefined) {
          return value === feature.value;
        }
      }
      return {
        text: serializeMediaFeature(node.name, node.value),
        needsParens: false,
      };
    }
    if (node.type === "raw") {
      return { text: node.text, needsParens: false };
    }
    if (node.type === "not") {
      const inner = evaluateCondition(node.operand);
      return typeof inner === "boolean"
        ? !inner
        : { text: `not ${wrapParens(inner)}`, needsParens: true };
    }
    // Visit all branches before folding to track mentions of the target feature.
    const terms = node.operands.map(evaluateCondition);
    // One true operand decides OR. One false operand decides AND.
    const decisiveValue = node.operator === "or";
    if (terms.includes(decisiveValue)) {
      return decisiveValue;
    }
    const remaining = terms.filter((term) => typeof term !== "boolean");
    if (remaining.length === 0) {
      return !decisiveValue;
    }
    if (remaining.length === 1) {
      return remaining[0];
    }
    return {
      text: remaining.map(wrapParens).join(` ${node.operator} `),
      needsParens: true,
    };
  };

  const evaluateQuery = ({
    condition,
    modifier,
    mediaType,
  }: MediaQueryNode): boolean | string => {
    const type = mediaType?.toLowerCase() ?? "all";
    const result = condition === null ? true : evaluateCondition(condition);
    // A false condition rules out any media type. For other conditions,
    // only "all" can be resolved without knowing the device's media type.
    if (result === false) {
      return modifier === "not";
    }
    if (type === "all") {
      if (result === true) {
        return modifier !== "not";
      }
      if (modifier === null) {
        return result.text;
      }
    }
    const prefix = modifier === null ? type : `${modifier} ${type}`;
    return result === true ? prefix : `${prefix} and ${wrapParens(result)}`;
  };

  // Even a query after "all" can be the only one mentioning the feature.
  const results = queries.map(evaluateQuery);
  const remaining = results.filter((item) => typeof item === "string");
  const value: ReducedMotionTruth = results.includes(true)
    ? true
    : remaining.length > 0
      ? "unknown"
      : false;
  return { mentionsTarget, value, text: remaining.join(", ") };
};

const NONE_EVALUATION: ReducedMotionMediaEvaluation = {
  mentionsReducedMotion: false,
  whenReduce: "unknown",
  whenNoPreference: "unknown",
  kind: "none",
};

export const evaluateReducedMotionMediaCondition = (
  condition: string | undefined
): ReducedMotionMediaEvaluation => {
  const parsed = parseMediaQueryCondition(condition);
  if (parsed === undefined) {
    return NONE_EVALUATION;
  }
  const reduceResult = evaluateMediaQueryList(
    parsed.queries,
    reducedMotionFeature("reduce")
  );
  if (reduceResult.mentionsTarget === false) {
    return NONE_EVALUATION;
  }
  const noPreferenceResult = evaluateMediaQueryList(
    parsed.queries,
    reducedMotionFeature("no-preference")
  );
  const whenReduce = reduceResult.value;
  const whenNoPreference = noPreferenceResult.value;

  let kind: ReducedMotionMediaConditionKind;
  if (whenReduce === true && whenNoPreference === false) {
    kind = "reduce-unconditional";
  } else if (whenReduce === "unknown" && whenNoPreference === false) {
    kind = "reduce-conditional";
  } else if (whenReduce === false) {
    kind = "no-preference";
  } else {
    kind = "mixed";
  }

  return {
    mentionsReducedMotion: true,
    whenReduce,
    whenNoPreference,
    kind,
  };
};

export const isReducedMotionMediaCondition = (
  condition: string | undefined
): boolean => {
  const { kind } = evaluateReducedMotionMediaCondition(condition);
  return kind === "reduce-unconditional" || kind === "reduce-conditional";
};

export const orderReducedMotionBreakpoints = <T extends { condition?: string }>(
  breakpoints: Iterable<T>
): T[] => {
  const nonReducedMotion: T[] = [];
  const unconditionalReducedMotion: T[] = [];
  const conditionalReducedMotion: T[] = [];
  for (const breakpoint of breakpoints) {
    const { kind } = evaluateReducedMotionMediaCondition(breakpoint.condition);
    if (kind === "reduce-unconditional") {
      unconditionalReducedMotion.push(breakpoint);
    } else if (kind === "reduce-conditional") {
      conditionalReducedMotion.push(breakpoint);
    } else {
      nonReducedMotion.push(breakpoint);
    }
  }
  return [
    ...nonReducedMotion,
    ...unconditionalReducedMotion,
    ...conditionalReducedMotion,
  ];
};

export const getSimulatedReducedMotionMode = (
  condition: string | undefined
): ReducedMotionMode | undefined => {
  const evaluation = evaluateReducedMotionMediaCondition(condition);
  if (
    evaluation.kind === "reduce-unconditional" ||
    evaluation.kind === "reduce-conditional"
  ) {
    return "reduce";
  }
  if (
    evaluation.kind === "no-preference" &&
    evaluation.whenNoPreference !== false
  ) {
    return "no-preference";
  }
  return undefined;
};

const simulateMediaCondition = (
  condition: string | undefined,
  feature: SimulatedFeature
): MediaRuleOptions | undefined => {
  const parsed = parseMediaQueryCondition(condition);
  if (parsed === undefined) {
    return undefined;
  }
  const result = evaluateMediaQueryList(parsed.queries, feature);
  if (result.mentionsTarget === false) {
    return undefined;
  }
  if (result.value === true) {
    return { mediaType: "all", sortCondition: condition };
  }
  if (result.value === false) {
    return { mediaType: "not all", sortCondition: condition };
  }
  if (result.text !== "") {
    return { condition: result.text, sortCondition: condition };
  }
  return undefined;
};

export const simulateReducedMotionMediaCondition = (
  condition: string | undefined,
  mode: ReducedMotionMode
): MediaRuleOptions | undefined =>
  simulateMediaCondition(condition, reducedMotionFeature(mode));

export const simulateMediaFeatureCondition = (
  condition: string | undefined,
  feature: string,
  value: string
): MediaRuleOptions | undefined =>
  simulateMediaCondition(condition, {
    name: feature.trim().toLowerCase(),
    value: value.trim().toLowerCase(),
  });
