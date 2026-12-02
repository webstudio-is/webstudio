import { matchSorter } from "match-sorter";
import { getExpressionIdentifiers } from "@webstudio-is/expression";
import { getExpressionErrorMessages } from "@webstudio-is/project-build/runtime";
import {
  type BindingTreeRange,
  MAX_TREE_DEPTH,
  formatExpressionPath,
  resolveSelectedBindingPath,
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
  for (const [identifier, value] of scopeEntries) {
    const resolved = resolveSelectedBindingPath({
      expression,
      variableId: identifier,
      aliases,
      value,
    });
    if (resolved !== undefined) {
      return {
        variableId: identifier,
        segments: JSON.parse(resolved.nodeId) as Array<string | number>,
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
    : JSON.stringify([target.variableId, ...target.segments]);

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
  const firstId = scopeEntries[0]?.[0];
  return firstId !== undefined
    ? { variableId: firstId, segments: [] }
    : undefined;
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
  const firstId = scopeEntries[0]?.[0];
  return firstId !== undefined
    ? { variableId: firstId, segments: [] }
    : undefined;
};

export type SelectedTreeState = {
  ancestorIds: string[];
  visibleRanges: Map<string, BindingTreeRange>;
};

export const deriveSelectedTreeState = ({
  variableId,
  variableName,
  segments,
  aliases,
  value,
}: {
  variableId: string | undefined;
  variableName: string | undefined;
  segments: ReadonlyArray<string | number>;
  aliases: ReadonlyMap<string, string>;
  value: unknown;
}): SelectedTreeState | undefined => {
  if (variableId === undefined || variableName === undefined) {
    return undefined;
  }
  const resolved = resolveSelectedBindingPath({
    expression: formatExpressionPath(variableName, segments),
    variableId,
    aliases,
    value,
  });
  if (resolved === undefined) {
    return undefined;
  }
  const ancestorIds = resolved.ancestorIds.map((ancestorId) =>
    JSON.stringify([
      variableId,
      ...(JSON.parse(ancestorId) as Array<string | number>),
    ])
  );
  const visibleRanges = new Map<string, BindingTreeRange>();
  for (const [rangeKey, range] of resolved.visibleRanges) {
    visibleRanges.set(
      JSON.stringify([
        variableId,
        ...(JSON.parse(rangeKey) as Array<string | number>),
      ]),
      range
    );
  }
  return { ancestorIds, visibleRanges };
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
