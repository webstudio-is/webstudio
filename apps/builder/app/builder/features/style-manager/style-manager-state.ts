import {
  hyphenateProperty,
  isKeyframesProperty,
  toVarFallback,
  toValue,
  type CssProperty,
  type StyleValue,
  type VarValue,
} from "@webstudio-is/css-engine";
import {
  ROOT_INSTANCE_ID,
  type Breakpoints,
  type CssVariableType,
  type Instance,
  type Instances,
  type Pages,
  type StyleDecl,
  type StyleManagerGroup,
  type StyleSourceSelections,
  type StyleSources,
} from "@webstudio-is/sdk";
import {
  getApplicableBreakpointIds,
  getLocalStyleSourceId,
  hasNestedHiddenStyleValue,
  stripHiddenFromStyleValue,
} from "@webstudio-is/project-build/runtime";
import {
  matchQuery,
  parseQuery,
} from "@webstudio-is/design-system/query-input-utils";
import type { StyleValueSourceColor } from "~/shared/style-object-model";
import { getInstanceKey } from "~/shared/nano-states/instances";
import { mapGroupBy } from "~/shared/shim";
import {
  STYLE_MANAGER_COPY,
  STYLE_MANAGER_SEARCH_SCOPES,
  type StyleManagerSearchScope,
} from "./style-manager-copy";

export const comparePropertyNames = new Intl.Collator(undefined, {
  numeric: true,
}).compare;

export type TokenInstanceTarget = {
  pageId?: string;
  selector: string[];
  label: string;
};

export type LocalStyleNode = {
  key: string;
  name: string;
  instance?: Instance;
  selector?: string[];
  sourceIds: string[];
  children: LocalStyleNode[];
};

export const isDeclaration = ({ property, value, modes }: StyleDecl) =>
  !modes?.length &&
  !isKeyframesProperty(property) &&
  value.type !== "keyframes";

export const getStyledLocalSources = (
  stylesBySource: ReadonlyMap<string, StyleDecl[]>,
  styleSources: StyleSources
) => {
  const styled = new Set<string>();
  for (const [id, declarations] of stylesBySource) {
    if (
      styleSources.get(id)?.type === "local" &&
      declarations.some(isDeclaration)
    ) {
      styled.add(id);
    }
  }
  return styled;
};

// Keep each Slot occurrence, even if another page references the same subtree.
// The Navigator omits structural Fragments but still shows their descendants.
export const getLocalStyleTree = ({
  pages,
  instances,
  styleSources,
  styleSourceSelections,
  styled,
  selectedKey,
  tokenInstanceIds,
  getLabel,
}: {
  pages?: Pages;
  instances: Instances;
  styleSources: StyleSources;
  styleSourceSelections: StyleSourceSelections;
  styled: ReadonlySet<string>;
  selectedKey: string;
  tokenInstanceIds?: ReadonlySet<string>;
  getLabel: (instance: Instance) => string;
}) => {
  const targets = new Map<string, LocalStyleNode & { label: string }>();
  const tokenTargets: TokenInstanceTarget[] = [];
  const visit = (
    pageId: string,
    id: string,
    ancestors: string[],
    path: string[]
  ): LocalStyleNode[] => {
    const instance = instances.get(id);
    if (!instance || id === ROOT_INSTANCE_ID || ancestors.includes(id)) {
      return [];
    }
    const selector = [id, ...ancestors];
    const name = getLabel(instance);
    const sourceIds =
      styleSourceSelections
        .get(id)
        ?.values.filter(
          (sourceId) => styleSources.get(sourceId)?.type === "local"
        ) ?? [];
    const key = getInstanceKey(selector);
    // Resetting the last declaration must not retarget the editor to :root.
    const selectable =
      sourceIds.length > 0 &&
      (key === selectedKey ||
        sourceIds.some((sourceId) => styled.has(sourceId)));
    const skip = instance.component === "Fragment" && !selectable;
    const labels = skip ? path : [...path, name];
    if (tokenInstanceIds?.has(id)) {
      tokenTargets.push({ pageId, selector, label: labels.join(" / ") });
    }
    const children = instance.children.flatMap((child) =>
      child.type === "id" ? visit(pageId, child.value, selector, labels) : []
    );
    if (skip || (!selectable && children.length === 0)) {
      return children;
    }
    const node = {
      key,
      selector,
      instance,
      name,
      sourceIds: selectable ? sourceIds : [],
      children,
    };
    if (selectable) {
      targets.set(key, { ...node, label: labels.join(" / ") });
    }
    return [node];
  };
  const roots: LocalStyleNode[] = [];
  if (pages) {
    for (const page of [
      ...pages.pages.values(),
      ...(pages.pageTemplates?.values() ?? []),
    ]) {
      const children = visit(page.id, page.rootInstanceId, [], [page.name]);
      if (children.length) {
        roots.push({ key: page.id, name: page.name, sourceIds: [], children });
      }
    }
  }
  if (tokenInstanceIds?.has(ROOT_INSTANCE_ID)) {
    tokenTargets.push({
      selector: [ROOT_INSTANCE_ID],
      label: STYLE_MANAGER_COPY.sections.globalRoot,
    });
  }
  for (const items of [tokenTargets, Array.from(targets.values())]) {
    for (const matches of mapGroupBy<{ label: string }, string>(
      items,
      (target) => target.label
    ).values()) {
      if (matches.length > 1) {
        matches.forEach((target, index) => {
          target.label += ` (${index + 1})`;
        });
      }
    }
  }
  return { roots, targets, tokenTargets };
};

export type ResolvedStyleManagerEntry = {
  property: CssProperty;
  value: StyleValue;
  /** Declaration defined at the selected breakpoint and state. */
  exactDecl?: StyleDecl;
  styleSourceId: string;
  /** Source cue consistent with Webstudio Style Panel. */
  sourceColor: StyleValueSourceColor;
  /** Human-readable provenance summary (breakpoint and state). */
  originLabel: string;
  type?: CssVariableType;
};

const formatOriginLabel = ({
  decl,
  breakpoints,
}: {
  decl: StyleDecl;
  breakpoints: Breakpoints;
}): string => {
  const parts: string[] = [];
  const bp = breakpoints.get(decl.breakpointId);
  parts.push(bp?.label ?? decl.breakpointId);
  if (decl.state) {
    parts.push(decl.state);
  }
  return parts.join(" · ");
};

export const resolveStyleSourceEntries = ({
  styleSourceId,
  localSourceIds,
  stylesBySource,
  styleSources,
  styleSourceSelections,
  breakpoints,
  selectedBreakpointId,
  selectedState,
}: {
  styleSourceId: string;
  localSourceIds?: readonly string[];
  stylesBySource: ReadonlyMap<string, StyleDecl[]>;
  styleSources: StyleSources;
  styleSourceSelections: StyleSourceSelections;
  breakpoints: Breakpoints;
  selectedBreakpointId: string | undefined;
  selectedState: string | undefined;
}) => {
  const sources =
    styleSourceId === ROOT_INSTANCE_ID
      ? (styleSourceSelections.get(ROOT_INSTANCE_ID)?.values ?? [])
      : (localSourceIds ?? [styleSourceId]);
  const editableId =
    styleSourceId === ROOT_INSTANCE_ID
      ? getLocalStyleSourceId({
          styleSources,
          styleSourceSelection: styleSourceSelections.get(ROOT_INSTANCE_ID),
        })
      : styleSourceId;
  const applicableBreakpoints =
    selectedBreakpointId !== undefined
      ? getApplicableBreakpointIds(breakpoints, selectedBreakpointId)
      : Array.from(breakpoints.keys());
  const breakpointRank = new Map(
    applicableBreakpoints.map((id, index) => [id, index])
  );

  // The index preserves declaration order within each source. A stable sort
  // keeps later sources last when state and breakpoint tie.
  const applicable = [...new Set(sources)]
    .flatMap((id) => stylesBySource.get(id) ?? [])
    .filter(
      (decl) =>
        isDeclaration(decl) &&
        breakpointRank.has(decl.breakpointId) &&
        (!decl.state || decl.state === selectedState)
    );
  const byProperty = mapGroupBy(
    applicable,
    (decl) => hyphenateProperty<string>(decl.property) as CssProperty
  );
  const entries = new Map<string, ResolvedStyleManagerEntry>();
  const names = [...byProperty.keys()].sort(
    (a, b) =>
      Number(b.startsWith("--")) - Number(a.startsWith("--")) ||
      comparePropertyNames(a, b)
  );
  for (const property of names) {
    const declarations = byProperty.get(property)!;
    declarations.sort(
      (left, right) =>
        Number(Boolean(left.state)) - Number(Boolean(right.state)) ||
        breakpointRank.get(left.breakpointId)! -
          breakpointRank.get(right.breakpointId)!
    );
    const exactDecl = declarations.findLast(
      (decl) =>
        (localSourceIds !== undefined || decl.styleSourceId === editableId) &&
        decl.breakpointId === selectedBreakpointId &&
        (decl.state || undefined) === (selectedState || undefined)
    );
    const winner = declarations.at(-1)!;
    const decl = exactDecl ?? winner;
    entries.set(property, {
      property,
      value: decl.value,
      exactDecl,
      styleSourceId: decl.styleSourceId,
      sourceColor: !exactDecl
        ? "remote"
        : winner === exactDecl
          ? "local"
          : "overwritten",
      originLabel: formatOriginLabel({ decl, breakpoints }),
      type: decl.type,
    });
  }
  return entries;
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
  name: string,
  entries: ReturnType<typeof resolveStyleSourceEntries>
) => {
  const property = hyphenateProperty(name.trim());
  return {
    property,
    duplicate: entries.get(property)?.exactDecl !== undefined,
  };
};

export const allSearchScopes: ReadonlySet<StyleManagerSearchScope> = new Set(
  Object.keys(STYLE_MANAGER_SEARCH_SCOPES) as StyleManagerSearchScope[]
);

const searchFields = [
  {
    name: "in",
    exclusive: "all",
    values: ["all", ...allSearchScopes],
    labels: {
      all: STYLE_MANAGER_COPY.searchAll,
      ...STYLE_MANAGER_SEARCH_SCOPES,
    },
  },
];

export const parseStyleManagerQuery = (value: string) => {
  const query = parseQuery(value, searchFields, { boolean: true });
  const values = new Set(query.filters.flatMap((filter) => filter.values));
  const scopes = new Set(
    [...allSearchScopes].filter((scope) => values.has(scope))
  );
  return { query, scopes: scopes.size ? scopes : allSearchScopes };
};

export const matchesStyleManagerQuery = (
  query: ReturnType<typeof parseStyleManagerQuery>["query"],
  scope: StyleManagerSearchScope | undefined,
  text: string
) =>
  matchQuery(query, [text], {
    text: (value) => value,
    values: (_value, field) => (field === "in" && scope ? [scope] : []),
  }).length > 0;

// Search and deferred rows show the same stored layers as the value control.
export const getDeclarationDisplay = (value: StyleValue) => {
  const hiddenChildren = hasNestedHiddenStyleValue(value);
  return {
    hiddenChildren,
    value:
      hiddenChildren || value.hidden ? stripHiddenFromStyleValue(value) : value,
  };
};

export const createDeclarationSearchMatcher = (
  query: string,
  scopes: ReadonlySet<StyleManagerSearchScope>
) => {
  const filter = query.trim().toLowerCase();
  return ({ property, value }: ResolvedStyleManagerEntry) =>
    (scopes.has(property.startsWith("--") ? "variable" : "property") &&
      property.toLowerCase().includes(filter)) ||
    (scopes.has("value") &&
      toValue(getDeclarationDisplay(value).value)
        .toLowerCase()
        .includes(filter));
};

export const createBooleanDeclarationMatcher =
  (query: ReturnType<typeof parseStyleManagerQuery>["query"]) =>
  ({ property, value }: ResolvedStyleManagerEntry) =>
    matchesStyleManagerQuery(
      query,
      property.startsWith("--") ? "variable" : "property",
      property
    ) ||
    matchesStyleManagerQuery(
      query,
      "value",
      toValue(getDeclarationDisplay(value).value)
    );

export const getDeclarationSections = ({
  entries,
  groups,
  ungroupedOrder,
  draftGroupId,
  query,
  scopes = allSearchScopes,
  showAllEntries = false,
  collapsedGroups,
  collapsedSearchGroups,
  matchEntry,
}: {
  entries: ReturnType<typeof resolveStyleSourceEntries>;
  groups: readonly StyleManagerGroup[];
  ungroupedOrder?: readonly string[];
  draftGroupId?: string;
  query: string;
  scopes?: ReadonlySet<StyleManagerSearchScope>;
  showAllEntries?: boolean;
  collapsedGroups: ReadonlySet<string>;
  collapsedSearchGroups?: ReadonlySet<string>;
  matchEntry?: (entry: ResolvedStyleManagerEntry) => boolean;
}) => {
  const searching = query.trim().length > 0;
  const filtering = searching && !showAllEntries;
  const matches = filtering
    ? (matchEntry ?? createDeclarationSearchMatcher(query, scopes))
    : () => true;
  const ungrouped = new Map(entries);
  const order = new Set(ungroupedOrder);
  const sections = groups
    .map((group) => {
      const groupEntries: ResolvedStyleManagerEntry[] = [];
      for (const property of group.properties) {
        order.delete(property);
        const entry = ungrouped.get(property);
        if (entry) {
          if (matches(entry)) {
            groupEntries.push(entry);
          }
          ungrouped.delete(property);
        }
      }
      return {
        group,
        groupEntries,
        isGroupOpen:
          group.id === draftGroupId ||
          !(searching ? collapsedSearchGroups : collapsedGroups)?.has(group.id),
      };
    })
    .filter(
      (section) =>
        !filtering ||
        section.group.id === draftGroupId ||
        section.groupEntries.length > 0
    );
  for (const name of ungrouped.keys()) {
    order.add(name);
  }
  const ungroupedEntries: ResolvedStyleManagerEntry[] = [];
  for (const name of order) {
    const entry = ungrouped.get(name);
    if (entry && matches(entry)) {
      ungroupedEntries.push(entry);
    }
  }
  const visibleEntries = [
    ...ungroupedEntries,
    ...sections.flatMap((section) =>
      section.isGroupOpen ? section.groupEntries : []
    ),
  ];
  return {
    ungroupedEntries,
    ungroupedNames: [...order],
    sections,
    visibleEntries,
    searching,
    noResults:
      filtering &&
      ungroupedEntries.length === 0 &&
      !sections.some((section) => section.groupEntries.length > 0),
  };
};
