import { matchSorter } from "match-sorter";
import {
  getExpressionIdentifiers,
  parseStaticMemberPath,
} from "@webstudio-is/expression";
import {
  decodeDataVariableName,
  encodeDataVariableName,
  evaluateExpressionSync,
  getExpressionErrorMessages,
} from "@webstudio-is/project-build/runtime";
import {
  decodeDataVariableId,
  type DataSources,
  type Instances,
  systemParameter,
  animationVariableId,
  getAnimationParameter,
  isAnimationVariableId,
} from "@webstudio-is/sdk";
import {
  type BindingTreeRange,
  MAX_TREE_DEPTH,
  formatBindingNodeId,
  isMatchingVariableRoot,
  resolveBindingSegments,
} from "./binding-data-tree";

const MAX_ARRAY_INDEX = 2 ** 32 - 1;

const isArrayIndexKey = (key: string) => {
  const index = Number(key);
  return (
    Number.isInteger(index) &&
    index >= 0 &&
    index < MAX_ARRAY_INDEX &&
    String(index) === key
  );
};

export const traverseScopeTerms = function* (
  rootValue: unknown
): Generator<string> {
  const visited = new Set<object>();
  const visit = function* (value: unknown, depth: number): Generator<string> {
    if (value === undefined) {
      yield "undefined";
      return;
    }
    if (value === null) {
      yield "null";
      return;
    }
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      typeof value === "bigint"
    ) {
      const text = String(value);
      if (text !== "") {
        yield text;
      }
      return;
    }
    if (
      typeof value !== "object" ||
      visited.has(value) ||
      depth >= MAX_TREE_DEPTH
    ) {
      return;
    }
    visited.add(value);
    const isArray = Array.isArray(value);
    for (const key in value) {
      if (Object.prototype.hasOwnProperty.call(value, key) === false) {
        continue;
      }
      yield isArray && isArrayIndexKey(key) ? `[${key}]` : key;
      try {
        yield* visit((value as Record<string, unknown>)[key], depth + 1);
      } catch {
        // Ignore properties whose getters throw during search indexing.
      }
    }
  };
  yield* visit(rootValue, 0);
};

export type PreviewTarget = {
  variableId: string;
  segments: Array<string | number>;
};

export const resolveBindingVariable = (
  identifier: string | undefined,
  dataSources: DataSources,
  instances: Instances
) => {
  const id = identifier && decodeDataVariableId(identifier);
  if (!id) {
    return;
  }
  if (id === systemParameter.id) {
    return systemParameter;
  }
  if (isAnimationVariableId(id)) {
    return getAnimationParameter(
      instances.get(id.slice(animationVariableId("").length))
    );
  }
  return dataSources.get(id);
};

export const buildScopeEntries = (
  scope: Record<string, unknown>,
  aliases: ReadonlyMap<string, string>
): Array<[string, unknown]> => {
  // Match ExpressionEditor's shadowing behavior when multiple scope entries
  // share the same display alias (e.g. global system and a page/user system).
  const entriesByName = new Map<string, [string, unknown]>();
  for (const entry of Object.entries(scope)) {
    const name = aliases.get(entry[0]) ?? entry[0];
    entriesByName.set(name, entry);
  }
  return Array.from(entriesByName.values());
};

export const resolveExpressionTarget = ({
  expression,
  scopeEntries,
  aliases,
}: {
  expression: string;
  scopeEntries: ReadonlyArray<[string, unknown]>;
  aliases: ReadonlyMap<string, string>;
}): PreviewTarget | undefined => {
  const parsedPath = parseStaticMemberPath(expression);
  if (parsedPath === undefined) {
    return undefined;
  }
  const [rootId, ...rawSegments] = parsedPath;
  for (const [identifier, value] of scopeEntries) {
    if (
      isMatchingVariableRoot({ rootId, variableId: identifier, aliases }) ===
      false
    ) {
      continue;
    }
    const resolved = resolveBindingSegments({ value, rawSegments });
    if (resolved !== undefined) {
      return {
        variableId: identifier,
        segments: resolved.segments,
      };
    }
  }
  return undefined;
};

export const getPreviewTargetKey = (
  target: PreviewTarget | undefined
): string | undefined =>
  target === undefined
    ? undefined
    : formatBindingNodeId(target.segments, target.variableId);

const getFirstVariableTarget = (
  scopeEntries: ReadonlyArray<[string, unknown]>
): PreviewTarget | undefined => {
  const firstId = scopeEntries[0]?.[0];
  return firstId !== undefined
    ? { variableId: firstId, segments: [] }
    : undefined;
};

export const resolveInitialPreviewTarget = ({
  expression,
  scopeEntries,
  aliases,
}: {
  expression: string;
  scopeEntries: ReadonlyArray<[string, unknown]>;
  aliases: ReadonlyMap<string, string>;
}): PreviewTarget | undefined => {
  const fromExpression = resolveExpressionTarget({
    expression,
    scopeEntries,
    aliases,
  });
  if (fromExpression !== undefined) {
    return fromExpression;
  }
  const usedIdentifiers = getExpressionIdentifiers(expression);
  for (const [identifier] of scopeEntries) {
    if (usedIdentifiers.has(identifier)) {
      return { variableId: identifier, segments: [] };
    }
  }
  for (const usedIdentifier of usedIdentifiers) {
    const usedName = aliases.get(usedIdentifier);
    if (usedName === undefined) {
      continue;
    }
    const matchingEntry = scopeEntries.find(
      ([identifier]) => (aliases.get(identifier) ?? identifier) === usedName
    );
    if (matchingEntry !== undefined) {
      return { variableId: matchingEntry[0], segments: [] };
    }
  }
  return getFirstVariableTarget(scopeEntries);
};

export const resolveActivePreviewTarget = ({
  previewTarget,
  scopeEntries,
}: {
  previewTarget: PreviewTarget | undefined;
  scopeEntries: ReadonlyArray<[string, unknown]>;
}): PreviewTarget | undefined => {
  if (
    previewTarget !== undefined &&
    scopeEntries.some(([identifier]) => identifier === previewTarget.variableId)
  ) {
    return previewTarget;
  }
  return getFirstVariableTarget(scopeEntries);
};

export type SelectedTreeState = {
  ancestorIds: string[];
  visibleRanges: Map<string, BindingTreeRange>;
};

export const deriveSelectedTreeState = ({
  variableId,
  segments,
  value,
}: {
  variableId: string | undefined;
  segments: ReadonlyArray<string | number>;
  value: unknown;
}): SelectedTreeState | undefined => {
  if (variableId === undefined) {
    return undefined;
  }
  const resolved = resolveBindingSegments({
    value,
    rawSegments: segments,
    idPrefix: variableId,
  });
  if (resolved === undefined) {
    return undefined;
  }
  return {
    ancestorIds: resolved.ancestorIds,
    visibleRanges: resolved.visibleRanges,
  };
};

export const getBindingValidationResult = ({
  expression,
  aliases,
}: {
  expression: string;
  aliases: ReadonlyMap<string, string>;
}): { errorsCount: number; isInvalid: boolean } => {
  const errors = getExpressionErrorMessages({
    expression,
    availableVariables: new Set(aliases.keys()),
  });
  return {
    errorsCount: errors.length,
    isInvalid: errors.length > 0,
  };
};

export type BindingExpressionEvaluation =
  | { status: "empty" }
  | { status: "value"; value: unknown }
  | { status: "error"; message: string };

const buildDisplayNameByToken = (
  aliases: ReadonlyMap<string, string>
): Map<string, string> => {
  const displayNameByToken = new Map<string, string>();
  for (const [identifier, alias] of aliases) {
    if (identifier !== alias) {
      displayNameByToken.set(identifier, alias);
    }
    const encodedAlias = encodeDataVariableName(alias);
    if (encodedAlias !== alias) {
      displayNameByToken.set(encodedAlias, alias);
    }
  }
  return displayNameByToken;
};

const formatErrorIdentifiers = (
  message: string,
  aliases?: ReadonlyMap<string, string>
): string => {
  if (aliases === undefined || aliases.size === 0) {
    return message;
  }
  const displayNameByToken = buildDisplayNameByToken(aliases);
  if (displayNameByToken.size === 0) {
    return message;
  }
  return message.replace(
    /[\p{L}\p{N}_$]+/gu,
    (token) => displayNameByToken.get(token) ?? token
  );
};

const DEFAULT_EVALUATION_ERROR_MESSAGE = "Expression evaluation failed";

export const formatEvaluationError = (
  error: unknown,
  aliases?: ReadonlyMap<string, string>
): string => {
  let message = "";
  try {
    if (error instanceof Error) {
      message = error.message || error.name;
    } else if (typeof error === "string") {
      message = error;
    } else {
      message = String(error);
    }
  } catch {
    message = DEFAULT_EVALUATION_ERROR_MESSAGE;
  }
  if (message.trim() === "") {
    return DEFAULT_EVALUATION_ERROR_MESSAGE;
  }
  return formatErrorIdentifiers(message, aliases);
};

const isPromiseLike = (value: unknown): value is PromiseLike<unknown> => {
  if (
    value === null ||
    (typeof value !== "object" && typeof value !== "function")
  ) {
    return false;
  }
  try {
    return typeof (value as { then?: unknown }).then === "function";
  } catch {
    return false;
  }
};

const resolveVariableKey = (identifier: string): string => {
  const decodedId = decodeDataVariableId(identifier);
  if (decodedId !== undefined) {
    return decodedId;
  }
  try {
    return decodeDataVariableName(identifier);
  } catch {
    return identifier;
  }
};

const buildLintContext = ({
  expression,
  variables,
  aliases,
}: {
  expression: string;
  variables: ReadonlyMap<string, unknown>;
  aliases: ReadonlyMap<string, string>;
}) => {
  const availableVariables = new Set<string>(aliases.keys());
  const variableValues = new Map<string, unknown>();

  for (const identifier of getExpressionIdentifiers(expression)) {
    const variableKey = resolveVariableKey(identifier);
    if (variables.has(variableKey) === false) {
      continue;
    }
    availableVariables.add(identifier);
    const value = variables.get(variableKey);
    if (isPromiseLike(value) === false) {
      variableValues.set(identifier, value);
    }
  }

  return {
    expression,
    availableVariables,
    variableValues,
  };
};

export const evaluateBindingExpressionSync = ({
  expression,
  scope,
  aliases,
}: {
  expression: string;
  scope: Record<string, unknown>;
  aliases: ReadonlyMap<string, string>;
}):
  | BindingExpressionEvaluation
  | { status: "pending"; promise: PromiseLike<unknown> } => {
  if (expression.trim() === "") {
    return { status: "empty" };
  }
  const variables = new Map<string, unknown>();
  for (const [name, value] of Object.entries(scope)) {
    variables.set(resolveVariableKey(name), value);
  }
  const errors = getExpressionErrorMessages(
    buildLintContext({ expression, variables, aliases })
  );
  if (errors.length > 0) {
    return {
      status: "error",
      message: formatErrorIdentifiers(errors.join("\n"), aliases),
    };
  }
  const pendingByKey = new Map<string, PromiseLike<unknown>>();
  for (const identifier of getExpressionIdentifiers(expression)) {
    const variableKey = resolveVariableKey(identifier);
    if (pendingByKey.has(variableKey)) {
      continue;
    }
    const value = variables.get(variableKey);
    if (isPromiseLike(value)) {
      pendingByKey.set(variableKey, value);
    }
  }
  if (pendingByKey.size > 0) {
    const promise = Promise.all(
      Array.from(
        pendingByKey,
        async ([variableKey, pendingValue]) =>
          [variableKey, await pendingValue] as const
      )
    ).then((resolvedEntries) => {
      const resolvedVariables = new Map(variables);
      for (const [variableKey, resolvedValue] of resolvedEntries) {
        resolvedVariables.set(variableKey, resolvedValue);
      }
      const resolvedErrors = getExpressionErrorMessages(
        buildLintContext({
          expression,
          variables: resolvedVariables,
          aliases,
        })
      );
      if (resolvedErrors.length > 0) {
        throw new Error(
          formatErrorIdentifiers(resolvedErrors.join("\n"), aliases)
        );
      }
      return evaluateExpressionSync(expression, resolvedVariables, {
        throwOnError: true,
      });
    });
    // Prevent unhandled rejections if the caller discards or switches before attaching handlers.
    promise.catch(() => {});
    return { status: "pending", promise };
  }
  try {
    const value = evaluateExpressionSync(expression, variables, {
      throwOnError: true,
    });
    if (isPromiseLike(value)) {
      const promise = Promise.resolve(value);
      // Prevent unhandled rejections if the caller discards or switches before attaching handlers.
      promise.catch(() => {});
      return { status: "pending", promise };
    }
    return { status: "value", value };
  } catch (error) {
    return { status: "error", message: formatEvaluationError(error, aliases) };
  }
};

export type SearchableScopeEntry = {
  entry: [string, unknown];
  name: string;
  terms: string[];
};

export const buildSearchableScopeEntries = ({
  scopeEntries,
  aliases,
  termsByIndex,
}: {
  scopeEntries: ReadonlyArray<[string, unknown]>;
  aliases: ReadonlyMap<string, string>;
  termsByIndex?: ReadonlyArray<string[] | undefined>;
}): SearchableScopeEntry[] =>
  scopeEntries.map((entry, index) => ({
    entry,
    name: aliases.get(entry[0]) ?? entry[0],
    terms: termsByIndex?.[index] ?? [],
  }));

export const filterSearchableScopeEntries = ({
  scopeEntries,
  searchableScopeEntries,
  search,
}: {
  scopeEntries: ReadonlyArray<[string, unknown]>;
  searchableScopeEntries: ReadonlyArray<SearchableScopeEntry>;
  search: string;
}): ReadonlyArray<[string, unknown]> => {
  const normalizedSearch = search.trim();
  if (normalizedSearch === "") {
    return scopeEntries;
  }
  return matchSorter(searchableScopeEntries, normalizedSearch, {
    keys: ["name", "terms"],
  }).map((item) => item.entry);
};
