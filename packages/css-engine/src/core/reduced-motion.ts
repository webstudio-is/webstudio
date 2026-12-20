import type { StyleValue } from "../schema";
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
  const hyphenated: string = hyphenateProperty(property);
  return hyphenated === "animation-name" || hyphenated === "animation";
};

export const isAnimationProperty = (property: string): boolean => {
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

const triNot = (value: ReducedMotionTruth): ReducedMotionTruth =>
  value === "unknown" ? "unknown" : !value;

const triAnd = (
  left: ReducedMotionTruth,
  right: ReducedMotionTruth
): ReducedMotionTruth => {
  if (left === false || right === false) {
    return false;
  }
  if (left === true && right === true) {
    return true;
  }
  return "unknown";
};

const triOr = (
  left: ReducedMotionTruth,
  right: ReducedMotionTruth
): ReducedMotionTruth => {
  if (left === true || right === true) {
    return true;
  }
  if (left === false && right === false) {
    return false;
  }
  return "unknown";
};

export const isStandaloneMediaQueryList = (condition: string): boolean => {
  const parsed = parseMediaQueryCondition(condition);
  return parsed !== undefined && parsed.wrappedAsFeature === false;
};

type FeatureEvaluator = (
  name: string,
  value: string | null
) => {
  value: ReducedMotionTruth;
  matched: boolean;
};

const evaluateReducedMotionFeature =
  (mode: ReducedMotionMode): FeatureEvaluator =>
  (name, value) => {
    if (name.toLowerCase() !== "prefers-reduced-motion") {
      return { value: "unknown", matched: false };
    }
    if (value === null) {
      return { value: mode === "reduce", matched: true };
    }
    const keyword = value.trim().toLowerCase();
    if (keyword === "reduce") {
      return { value: mode === "reduce", matched: true };
    }
    if (keyword === "no-preference") {
      return { value: mode === "no-preference", matched: true };
    }
    return { value: false, matched: true };
  };

const evaluateMediaFeatureValue = (
  targetFeature: string,
  targetValue: string
): FeatureEvaluator => {
  const normalizedFeature = targetFeature.trim().toLowerCase();
  const normalizedValue = targetValue.trim().toLowerCase();
  return (name, value) => {
    if (name.toLowerCase() !== normalizedFeature) {
      return { value: "unknown", matched: false };
    }
    if (value === null) {
      return { value: "unknown", matched: true };
    }
    const featureValue = value.trim().toLowerCase();
    return { value: featureValue === normalizedValue, matched: true };
  };
};

type SimplifiedCondition =
  | { kind: "const"; value: boolean }
  | { kind: "expr"; text: string; needsParens: boolean };

const wrapParens = (item: { text: string; needsParens: boolean }): string =>
  item.needsParens ? `(${item.text})` : item.text;

const evaluateConditionNode = (
  node: MediaConditionNode,
  evaluateFeature: FeatureEvaluator
): {
  value: ReducedMotionTruth;
  mentionsTarget: boolean;
  simplified: SimplifiedCondition;
} => {
  if (node.type === "feature") {
    const featureResult = evaluateFeature(node.name, node.value);
    if (featureResult.matched) {
      if (featureResult.value === true || featureResult.value === false) {
        return {
          value: featureResult.value,
          mentionsTarget: true,
          simplified: { kind: "const", value: featureResult.value },
        };
      }
      return {
        value: "unknown",
        mentionsTarget: true,
        simplified: {
          kind: "expr",
          text: serializeMediaFeature(node.name, node.value),
          needsParens: false,
        },
      };
    }
    return {
      value: "unknown",
      mentionsTarget: false,
      simplified: {
        kind: "expr",
        text: serializeMediaFeature(node.name, node.value),
        needsParens: false,
      },
    };
  }

  if (node.type === "raw") {
    return {
      value: "unknown",
      mentionsTarget: false,
      simplified: {
        kind: "expr",
        text: node.text,
        needsParens: false,
      },
    };
  }

  if (node.type === "not") {
    const inner = evaluateConditionNode(node.operand, evaluateFeature);
    const value = triNot(inner.value);
    if (inner.simplified.kind === "const") {
      return {
        value,
        mentionsTarget: inner.mentionsTarget,
        simplified: { kind: "const", value: !inner.simplified.value },
      };
    }
    return {
      value,
      mentionsTarget: inner.mentionsTarget,
      simplified: {
        kind: "expr",
        text: `not ${wrapParens(inner.simplified)}`,
        needsParens: true,
      },
    };
  }

  const { operator, operands } = node;
  let mentionsTarget = false;
  let value: ReducedMotionTruth = operator === "and" ? true : false;
  const remainingExprs: Array<{ text: string; needsParens: boolean }> = [];

  for (const operandNode of operands) {
    const operand = evaluateConditionNode(operandNode, evaluateFeature);
    mentionsTarget ||= operand.mentionsTarget;
    value =
      operator === "and"
        ? triAnd(value, operand.value)
        : triOr(value, operand.value);
    if (operand.simplified.kind === "expr") {
      remainingExprs.push(operand.simplified);
    }
  }

  if (value === true || value === false) {
    return {
      value,
      mentionsTarget,
      simplified: { kind: "const", value },
    };
  }

  if (remainingExprs.length === 1) {
    return {
      value,
      mentionsTarget,
      simplified: {
        kind: "expr",
        text: remainingExprs[0].text,
        needsParens: remainingExprs[0].needsParens,
      },
    };
  }

  return {
    value,
    mentionsTarget,
    simplified: {
      kind: "expr",
      text: remainingExprs.map(wrapParens).join(` ${operator} `),
      needsParens: true,
    },
  };
};

const evaluateMediaQueryNode = (
  query: MediaQueryNode,
  evaluateFeature: FeatureEvaluator
): {
  value: ReducedMotionTruth;
  mentionsTarget: boolean;
  simplified: SimplifiedCondition;
} => {
  const mediaType = query.mediaType?.toLowerCase() ?? null;
  const mediaTypeValue: ReducedMotionTruth =
    mediaType === null || mediaType === "all" ? true : "unknown";
  const conditionResult =
    query.condition !== null
      ? evaluateConditionNode(query.condition, evaluateFeature)
      : {
          value: true as ReducedMotionTruth,
          mentionsTarget: false,
          simplified: { kind: "const" as const, value: true },
        };

  const combinedValue = triAnd(mediaTypeValue, conditionResult.value);
  const modifier = query.modifier?.toLowerCase() ?? null;
  const finalValue = modifier === "not" ? triNot(combinedValue) : combinedValue;

  if (finalValue === true || finalValue === false) {
    return {
      value: finalValue,
      mentionsTarget: conditionResult.mentionsTarget,
      simplified: { kind: "const", value: finalValue },
    };
  }

  const parts: string[] = [];
  if (modifier === "only" && mediaType !== null) {
    parts.push(`only ${mediaType}`);
  } else if (modifier === "not") {
    if (mediaType !== null) {
      parts.push(`not ${mediaType}`);
    }
  } else if (mediaType !== null && mediaType !== "all") {
    parts.push(mediaType);
  }

  let queryText = "";
  if (conditionResult.simplified.kind === "expr") {
    const conditionText = wrapParens(conditionResult.simplified);
    if (parts.length > 0) {
      queryText = `${parts.join(" ")} and ${conditionText}`;
    } else if (modifier === "not") {
      queryText = `not ${conditionText}`;
    } else {
      queryText = conditionResult.simplified.text;
    }
  } else {
    queryText = parts.join(" ");
  }

  return {
    value: finalValue,
    mentionsTarget: conditionResult.mentionsTarget,
    simplified: {
      kind: "expr",
      text: queryText,
      needsParens: false,
    },
  };
};

const evaluateMediaQueryList = (
  queries: readonly MediaQueryNode[],
  evaluateFeature: FeatureEvaluator
): {
  value: ReducedMotionTruth;
  mentionsTarget: boolean;
  simplified: SimplifiedCondition;
} => {
  let value: ReducedMotionTruth = false;
  let mentionsTarget = false;
  const remainingQueries: string[] = [];

  for (const query of queries) {
    const queryResult = evaluateMediaQueryNode(query, evaluateFeature);
    mentionsTarget ||= queryResult.mentionsTarget;
    value = triOr(value, queryResult.value);
    if (queryResult.simplified.kind === "expr" && queryResult.simplified.text) {
      remainingQueries.push(queryResult.simplified.text);
    }
  }

  if (value === true || value === false) {
    return {
      value,
      mentionsTarget,
      simplified: { kind: "const", value },
    };
  }

  return {
    value,
    mentionsTarget,
    simplified: {
      kind: "expr",
      text: remainingQueries.join(", "),
      needsParens: false,
    },
  };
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
    evaluateReducedMotionFeature("reduce")
  );
  if (reduceResult.mentionsTarget === false) {
    return NONE_EVALUATION;
  }
  const noPreferenceResult = evaluateMediaQueryList(
    parsed.queries,
    evaluateReducedMotionFeature("no-preference")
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

export const isUnconditionalReducedMotionMediaCondition = (
  condition: string | undefined
): boolean =>
  evaluateReducedMotionMediaCondition(condition).kind ===
  "reduce-unconditional";

export const isNoPreferenceReducedMotionMediaCondition = (
  condition: string | undefined
): boolean =>
  evaluateReducedMotionMediaCondition(condition).kind === "no-preference";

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

const simulateMediaConditionWithEvaluator = (
  condition: string | undefined,
  evaluateFeature: FeatureEvaluator
): MediaRuleOptions | undefined => {
  const parsed = parseMediaQueryCondition(condition);
  if (parsed === undefined) {
    return undefined;
  }
  const result = evaluateMediaQueryList(parsed.queries, evaluateFeature);
  if (result.mentionsTarget === false) {
    return undefined;
  }
  if (result.value === true) {
    return { mediaType: "all", sortCondition: condition };
  }
  if (result.value === false) {
    return { mediaType: "not all", sortCondition: condition };
  }
  if (result.simplified.kind === "expr" && result.simplified.text !== "") {
    return { condition: result.simplified.text, sortCondition: condition };
  }
  return undefined;
};

export const simulateReducedMotionMediaCondition = (
  condition: string | undefined,
  mode: ReducedMotionMode
): MediaRuleOptions | undefined =>
  simulateMediaConditionWithEvaluator(
    condition,
    evaluateReducedMotionFeature(mode)
  );

export const simulateMediaFeatureCondition = (
  condition: string | undefined,
  feature: string,
  value: string
): MediaRuleOptions | undefined =>
  simulateMediaConditionWithEvaluator(
    condition,
    evaluateMediaFeatureValue(feature, value)
  );
