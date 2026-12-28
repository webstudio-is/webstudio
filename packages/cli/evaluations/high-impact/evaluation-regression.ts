// Compares versioned evaluation results with compatible baselines and applies
// the suite's explicit quality and token-regression acceptance rules.
import type { AgentEvaluationResult } from "./agent-runner";

export type EvaluationMetricDelta = {
  metric: string;
  baseline: number;
  current: number;
  delta: number;
  deltaPercent?: number;
};

export type EvaluationRegression = {
  metric: string;
  baseline: number | "passed" | "unavailable";
  current: number | "failed" | "missing";
  allowed?: number;
};

export type EvaluationComparison = {
  status: "passed" | "regressed" | "missing" | "incompatible";
  baselineCommandSha256?: string;
  maxMetricRegressionPercent: number;
  maxTokenRegressionPercent: number;
  deltas: EvaluationMetricDelta[];
  regressions: EvaluationRegression[];
};

export const maxMetricRegressionPercent = 15;
export const maxTokenRegressionPercent = 50;

export const isEvaluationComparisonAccepted = ({
  comparison,
  requireBaseline,
  updateBaselines,
}: {
  comparison: EvaluationComparison;
  requireBaseline: boolean;
  updateBaselines: boolean;
}) => {
  if (comparison.status === "passed") {
    return true;
  }
  if (comparison.status === "regressed") {
    return false;
  }
  return updateBaselines || requireBaseline === false;
};

export const shouldUpdateEvaluationBaselines = ({
  updateBaselines,
  evaluationsPassed,
  comparisonsPassed,
  aggregateTokensPassed,
}: {
  updateBaselines: boolean;
  evaluationsPassed: boolean;
  comparisonsPassed: boolean;
  aggregateTokensPassed: boolean;
}) =>
  updateBaselines &&
  evaluationsPassed &&
  comparisonsPassed &&
  aggregateTokensPassed;

const isCompatibleBaseline = (
  current: AgentEvaluationResult,
  baseline: AgentEvaluationResult
) =>
  current.schemaVersion === baseline.schemaVersion &&
  current.fixtureId === baseline.fixtureId &&
  current.cli === baseline.cli &&
  current.provider === baseline.provider &&
  current.model === baseline.model &&
  current.reasoningEffort === baseline.reasoningEffort;

const zeroToleranceMetrics = ["failed", "retries", "broadReads"] as const;

// Failed attempts distort the cost of completing the task. Keep their
// deltas for review, but require a clean run to establish a new baseline.
const isSuccessfulBaseline = (result: AgentEvaluationResult) =>
  result.outcome === "passed" &&
  Object.values(result.checks).every((check) => check === "passed") &&
  zeroToleranceMetrics.every(
    (metric) => result.metrics.toolCalls[metric] === 0
  );

const hasSameChecks = (
  current: AgentEvaluationResult,
  baseline: AgentEvaluationResult
) =>
  Object.keys(current.checks).length === Object.keys(baseline.checks).length &&
  Object.keys(current.checks).every((check) =>
    Object.hasOwn(baseline.checks, check)
  );

export const isAggregateTokenBaselineNonRegressed = (
  current: readonly AgentEvaluationResult[],
  baselines: readonly AgentEvaluationResult[]
) => {
  const baselineByFixture = new Map(
    baselines.map((baseline) => [baseline.fixtureId, baseline])
  );
  let currentTotal = 0;
  let baselineTotal = 0;
  let compared = 0;
  for (const result of current) {
    const baseline = baselineByFixture.get(result.fixtureId);
    if (
      baseline === undefined ||
      isCompatibleBaseline(result, baseline) === false ||
      isSuccessfulBaseline(baseline) === false ||
      hasSameChecks(result, baseline) === false
    ) {
      continue;
    }
    const currentTokens = result.metrics.tokens?.output;
    const baselineTokens = baseline.metrics.tokens?.output;
    if (currentTokens === undefined || baselineTokens === undefined) {
      return false;
    }
    currentTotal += currentTokens;
    baselineTotal += baselineTokens;
    compared += 1;
  }
  return compared === 0 || currentTotal <= baselineTotal;
};

const gatedMetricPaths = new Set([
  "metrics.tokens.output",
  "metrics.mcpCatalog.latestResponseBytes",
  "metrics.mcpCatalog.latestInputSchemaBytes",
  "metrics.toolCalls.total",
  "metrics.toolCalls.focusedReads",
  "metrics.toolCalls.totalResponseBytes",
]);

const getNumericMetrics = (
  value: unknown,
  path: string[] = [],
  metrics = new Map<string, number>()
) => {
  if (typeof value === "number" && Number.isFinite(value)) {
    metrics.set(path.join("."), value);
    return metrics;
  }
  if (typeof value !== "object" || value === null) {
    return metrics;
  }
  for (const [key, child] of Object.entries(value)) {
    getNumericMetrics(child, [...path, key], metrics);
  }
  return metrics;
};

export const compareEvaluationResult = (
  current: AgentEvaluationResult,
  baseline: AgentEvaluationResult | undefined
): EvaluationComparison => {
  const empty = {
    maxMetricRegressionPercent,
    maxTokenRegressionPercent,
    deltas: [],
    regressions: [],
  };
  const currentMetrics = getNumericMetrics(current.metrics, ["metrics"]);
  const baselineMetrics =
    baseline !== undefined && isCompatibleBaseline(current, baseline)
      ? getNumericMetrics(baseline.metrics, ["metrics"])
      : undefined;
  const regressions: EvaluationRegression[] = zeroToleranceMetrics.flatMap(
    (key) => {
      const metric = `metrics.toolCalls.${key}`;
      const value = current.metrics.toolCalls[key];
      return value > 0
        ? [
            {
              metric,
              baseline: baselineMetrics?.get(metric) ?? "unavailable",
              current: value,
              allowed: 0,
            },
          ]
        : [];
    }
  );
  if (baseline === undefined || baselineMetrics === undefined) {
    return {
      ...empty,
      status: regressions.length
        ? "regressed"
        : baseline === undefined
          ? "missing"
          : "incompatible",
      regressions,
    };
  }
  const invalidBaseline = isSuccessfulBaseline(baseline) === false;
  const deltas: EvaluationMetricDelta[] = [];
  for (const [metric, baselineValue] of baselineMetrics) {
    const currentValue = currentMetrics.get(metric);
    if (currentValue === undefined) {
      continue;
    }
    const rawDelta = currentValue - baselineValue;
    const delta = Math.round(rawDelta * 10_000) / 10_000;
    deltas.push({
      metric,
      baseline: baselineValue,
      current: currentValue,
      delta,
      ...(baselineValue === 0
        ? {}
        : {
            deltaPercent:
              Math.round((rawDelta / baselineValue) * 100 * 100) / 100,
          }),
    });
    if (invalidBaseline || !gatedMetricPaths.has(metric)) {
      continue;
    }
    const regressionPercent =
      metric === "metrics.tokens.output"
        ? maxTokenRegressionPercent
        : maxMetricRegressionPercent;
    const relativeIncrease = Math.floor(
      baselineValue * (regressionPercent / 100) +
        Number.EPSILON * Math.max(1, baselineValue)
    );
    const minimumIncrease =
      baselineValue > 0 &&
      (metric === "metrics.toolCalls.total" ||
        metric === "metrics.toolCalls.focusedReads")
        ? 1
        : 0;
    const allowed = baselineValue + Math.max(minimumIncrease, relativeIncrease);
    if (currentValue > allowed) {
      regressions.push({
        metric,
        baseline: baselineValue,
        current: currentValue,
        allowed,
      });
    }
  }
  for (const [check, baselineOutcome] of Object.entries(baseline.checks)) {
    if (baselineOutcome === "passed" && current.checks[check] !== "passed") {
      regressions.push({
        metric: `checks.${check}`,
        baseline: "passed",
        current: current.checks[check] ?? "missing",
      });
    }
  }
  if (
    baseline.outcome === "passed" &&
    current.outcome === "failed" &&
    regressions.some(({ metric }) => metric.startsWith("checks.")) === false
  ) {
    regressions.push({
      metric: "outcome",
      baseline: "passed",
      current: "failed",
    });
  }
  return {
    status:
      regressions.length > 0
        ? "regressed"
        : invalidBaseline || !hasSameChecks(current, baseline)
          ? "incompatible"
          : "passed",
    baselineCommandSha256: baseline.commandSha256,
    maxMetricRegressionPercent,
    maxTokenRegressionPercent,
    deltas,
    regressions,
  };
};
