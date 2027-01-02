import { computed } from "nanostores";
import {
  hyphenateProperty,
  isKeyframesProperty,
  toValue,
  toVarFallback,
  type CustomProperty,
  type StyleValue,
  type VarValue,
} from "@webstudio-is/css-engine";
import { camelCaseProperty } from "@webstudio-is/css-data";
import {
  ROOT_INSTANCE_ID,
  THEME_ATTRIBUTE_NAME,
  getStyleDeclKey,
  type CssVariableType,
  type Instance,
  type Props,
  type StyleDecl,
  type StyleManagerTheme,
  type StyleSource,
  type StyleSourceSelections,
  type StyleSourceToken,
  type StyleSources,
  type Styles,
} from "@webstudio-is/sdk";
import {
  findCssVariableUsagesByInstance,
  getReferencedCssVariables,
  getStyleSourceUsages,
  isBaseWidthBreakpoint,
} from "@webstudio-is/project-build/runtime";
import {
  $breakpoints,
  $props,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import { CSS_VARIABLE_TYPE_LABELS } from "./style-manager-copy";
import { inferCssVariableType } from "./token-type-inventory";

export type StyleManagerTokenEntry = {
  id: StyleSourceToken["id"];
  name: StyleSourceToken["name"];
  locked: boolean;
  declarations: StyleDecl[];
  declarationCount: number;
  usageCount: number;
};

export type StyleManagerCssVariableDefinition = {
  property: CustomProperty;
  styleSourceId: StyleSource["id"];
  styleSourceName: string;
  instanceId?: Instance["id"];
  isRoot: boolean;
  breakpointId: StyleDecl["breakpointId"];
  state: StyleDecl["state"];
  value: StyleValue;
  /** Optional persisted type metadata on this CSS variable declaration. */
  type: CssVariableType | undefined;
  /** Derived default type suggestion based on this definition's value. */
  suggestedType: CssVariableType | undefined;
};

export type StyleManagerCssVariableEntry = {
  property: CustomProperty;
  definitions: StyleManagerCssVariableDefinition[];
  usageCount: number;
  isUnused: boolean;
};

const getTokenDeclarations = (
  styles: Iterable<StyleDecl> | Styles,
  tokenId: StyleSourceToken["id"],
  filter?: {
    breakpointId?: StyleDecl["breakpointId"];
    state?: StyleDecl["state"];
  }
): StyleDecl[] => {
  const styleList = styles instanceof Map ? styles.values() : styles;
  const declarations: StyleDecl[] = [];
  for (const declaration of styleList) {
    if (declaration.styleSourceId !== tokenId) {
      continue;
    }
    if (
      filter?.breakpointId !== undefined &&
      declaration.breakpointId !== filter.breakpointId
    ) {
      continue;
    }
    if (
      filter !== undefined &&
      "state" in filter &&
      declaration.state !== filter.state
    ) {
      continue;
    }
    declarations.push(declaration);
  }
  declarations.sort((left, right) => {
    const breakpointCompare = left.breakpointId.localeCompare(
      right.breakpointId
    );
    if (breakpointCompare !== 0) {
      return breakpointCompare;
    }
    const stateCompare = (left.state ?? "").localeCompare(right.state ?? "");
    if (stateCompare !== 0) {
      return stateCompare;
    }
    return left.property.localeCompare(right.property);
  });
  return declarations;
};

const getStyleSourceLabel = (styleSource: StyleSource | undefined) => {
  if (styleSource === undefined || styleSource.type === "local") {
    return "Local";
  }
  if (styleSource.type === "tag") {
    return styleSource.tag;
  }
  return styleSource.name;
};

const buildStyleManagerTokens = ({
  styleSources,
  styles,
  styleSourceSelections,
}: {
  styleSources: StyleSources;
  styles: Styles;
  styleSourceSelections: StyleSourceSelections;
}): StyleManagerTokenEntry[] => {
  const usagesByStyleSource = getStyleSourceUsages(
    styleSourceSelections.values()
  );
  const declarationsBySource = new Map<StyleSource["id"], StyleDecl[]>();
  for (const styleDecl of styles.values()) {
    const list = declarationsBySource.get(styleDecl.styleSourceId) ?? [];
    list.push(styleDecl);
    declarationsBySource.set(styleDecl.styleSourceId, list);
  }

  const tokens: StyleManagerTokenEntry[] = [];
  for (const styleSource of styleSources.values()) {
    if (styleSource.type !== "token") {
      continue;
    }
    const declarations = getTokenDeclarations(
      declarationsBySource.get(styleSource.id) ?? [],
      styleSource.id
    );
    tokens.push({
      id: styleSource.id,
      name: styleSource.name,
      locked: styleSource.locked === true,
      declarations,
      declarationCount: declarations.length,
      usageCount: usagesByStyleSource.get(styleSource.id)?.size ?? 0,
    });
  }

  tokens.sort((left, right) => left.name.localeCompare(right.name));
  return tokens;
};

const buildStyleManagerCssVariables = ({
  styleSources,
  styles,
  styleSourceSelections,
  props,
}: {
  styleSources: StyleSources;
  styles: Styles;
  styleSourceSelections: StyleSourceSelections;
  props: Props;
}): StyleManagerCssVariableEntry[] => {
  const instanceIdsByStyleSource = getStyleSourceUsages(
    styleSourceSelections.values()
  );
  const { counts } = findCssVariableUsagesByInstance({
    styleSourceSelections: styleSourceSelections.values(),
    styles: styles.values(),
    props: props.values(),
  });
  const referencedVariables = getReferencedCssVariables({
    styles: styles.values(),
    props: props.values(),
  });
  const definitionsByProperty = new Map<
    CustomProperty,
    StyleManagerCssVariableDefinition[]
  >();
  for (const styleDecl of styles.values()) {
    if (styleDecl.property.startsWith("--") === false) {
      continue;
    }
    const property = styleDecl.property as CustomProperty;
    const styleSource = styleSources.get(styleDecl.styleSourceId);
    const instanceIds = instanceIdsByStyleSource.get(styleDecl.styleSourceId);
    const definitions = definitionsByProperty.get(property) ?? [];
    definitions.push({
      property,
      styleSourceId: styleDecl.styleSourceId,
      styleSourceName: getStyleSourceLabel(styleSource),
      instanceId: instanceIds?.values().next().value,
      isRoot: instanceIds?.has(ROOT_INSTANCE_ID) ?? false,
      breakpointId: styleDecl.breakpointId,
      state: styleDecl.state,
      value: styleDecl.value,
      type: styleDecl.type,
      suggestedType: inferCssVariableType({ value: styleDecl.value }),
    });
    definitionsByProperty.set(property, definitions);
  }

  const entries: StyleManagerCssVariableEntry[] = [];
  for (const [property, definitions] of definitionsByProperty) {
    definitions.sort((left, right) => {
      if (left.isRoot !== right.isRoot) {
        return left.isRoot ? -1 : 1;
      }
      const sourceCompare = left.styleSourceName.localeCompare(
        right.styleSourceName
      );
      if (sourceCompare !== 0) {
        return sourceCompare;
      }
      const breakpointCompare = left.breakpointId.localeCompare(
        right.breakpointId
      );
      if (breakpointCompare !== 0) {
        return breakpointCompare;
      }
      return (left.state ?? "").localeCompare(right.state ?? "");
    });
    entries.push({
      property,
      definitions,
      usageCount: counts.get(property) ?? 0,
      isUnused: referencedVariables.has(property) === false,
    });
  }

  // Refine suggestedType for var() alias definitions using resolved project values.
  for (const entry of entries) {
    for (const definition of entry.definitions) {
      if (definition.value.type === "var") {
        const resolvedValue = resolveStyleManagerValuePreview(
          definition.value,
          entries
        );
        definition.suggestedType = inferCssVariableType({
          value: definition.value,
          resolvedValue,
        });
      }
    }
  }

  entries.sort((left, right) => left.property.localeCompare(right.property));
  return entries;
};

export const filterStyleManagerTokens = (
  tokens: ReadonlyArray<StyleManagerTokenEntry>,
  query: string
) => {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) {
    return tokens;
  }
  return tokens.filter(
    (token) =>
      token.name.toLowerCase().includes(normalized) ||
      token.declarations.some(
        (declaration) =>
          declaration.property.toLowerCase().includes(normalized) ||
          hyphenateProperty(declaration.property as string)
            .toLowerCase()
            .includes(normalized) ||
          toValue(declaration.value).toLowerCase().includes(normalized)
      )
  );
};

export const filterStyleManagerCssVariables = (
  variables: ReadonlyArray<StyleManagerCssVariableEntry>,
  query: string
) => {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) {
    return variables;
  }
  return variables.filter(
    (variable) =>
      variable.property.toLowerCase().includes(normalized) ||
      variable.definitions.some((definition) => {
        if (
          definition.styleSourceName.toLowerCase().includes(normalized) ||
          (definition.isRoot && ":root".includes(normalized))
        ) {
          return true;
        }
        if (toValue(definition.value).toLowerCase().includes(normalized)) {
          return true;
        }
        if (definition.type !== undefined) {
          if (
            definition.type.toLowerCase().includes(normalized) ||
            CSS_VARIABLE_TYPE_LABELS[definition.type]
              .toLowerCase()
              .includes(normalized)
          ) {
            return true;
          }
        }
        return false;
      })
  );
};

const getProjectCssVariableOptions = (
  variables: ReadonlyArray<StyleManagerCssVariableEntry>
): VarValue[] =>
  variables.map((variable) => ({
    type: "var",
    value: variable.property.slice(2),
    fallback:
      variable.definitions[0] === undefined
        ? undefined
        : toVarFallback(variable.definitions[0].value),
  }));

const getProjectColorCssVariableOptions = (
  variables: ReadonlyArray<StyleManagerCssVariableEntry>
): VarValue[] =>
  variables.flatMap((entry) => {
    const primary = entry.definitions[0];
    if (primary !== undefined && primary.type !== undefined) {
      if (primary.type !== "color") {
        return [];
      }
      return [
        {
          type: "var" as const,
          value: entry.property.slice(2),
          fallback: toVarFallback(primary.value),
        },
      ];
    }
    const fallback =
      primary === undefined ? undefined : toVarFallback(primary.value);
    if (
      fallback?.type === "rgb" ||
      fallback?.type === "color" ||
      fallback?.type === "keyword" ||
      fallback?.type === "unparsed"
    ) {
      return [
        {
          type: "var" as const,
          value: entry.property.slice(2),
          fallback,
        },
      ];
    }
    return [];
  });

export const $styleManagerTokens = computed(
  [$styleSources, $styles, $styleSourceSelections],
  (styleSources, styles, styleSourceSelections) =>
    buildStyleManagerTokens({ styleSources, styles, styleSourceSelections })
);

export const $styleManagerCssVariables = computed(
  [$styleSources, $styles, $styleSourceSelections, $props],
  (styleSources, styles, styleSourceSelections, props) =>
    buildStyleManagerCssVariables({
      styleSources,
      styles,
      styleSourceSelections,
      props,
    })
);

export const $styleManagerAvailableVariables = computed(
  $styleManagerCssVariables,
  getProjectCssVariableOptions
);

export const $styleManagerAvailableColorVariables = computed(
  $styleManagerCssVariables,
  getProjectColorCssVariableOptions
);

export const $styleManagerBaseBreakpointId = computed(
  $breakpoints,
  (breakpoints) => {
    const list = Array.from(breakpoints.values());
    return list.find(isBaseWidthBreakpoint)?.id ?? list[0]?.id ?? "base";
  }
);

export const getCssVariableDeclaration = (
  styles: Styles,
  {
    styleSourceId,
    property,
    breakpointId,
    state,
  }: {
    styleSourceId: StyleSource["id"];
    property: CustomProperty;
    breakpointId: StyleDecl["breakpointId"];
    state?: StyleDecl["state"];
  }
): StyleDecl | undefined =>
  styles.get(
    getStyleDeclKey({
      styleSourceId,
      breakpointId,
      state,
      property: camelCaseProperty(property),
    })
  );

export const getTokenCssStyleMap = (
  styles: Styles,
  {
    tokenId,
    breakpointId,
    state,
  }: {
    tokenId: StyleSource["id"];
    breakpointId: StyleDecl["breakpointId"];
    state?: StyleDecl["state"];
  }
): Map<string, StyleValue> => {
  const map = new Map<string, StyleValue>();
  for (const declaration of getTokenDeclarations(styles, tokenId, {
    breakpointId,
    state,
  })) {
    const property = declaration.property as string;
    map.set(
      isKeyframesProperty(property) ? property : hyphenateProperty(property),
      declaration.value
    );
  }
  return map;
};

/**
 * Resolve `var(--...)` alias chains against project-wide Style Manager CSS
 * variable definitions (with cycle protection) so controls can preview computed
 * values such as color swatches without requiring a selected canvas instance.
 */
export const resolveStyleManagerValuePreview = (
  value: StyleValue | undefined,
  variables: ReadonlyArray<StyleManagerCssVariableEntry>
): StyleValue | undefined => {
  if (value === undefined) {
    return;
  }
  const byProperty = new Map<CustomProperty, StyleValue>();
  for (const entry of variables) {
    const primary = entry.definitions[0];
    if (primary !== undefined) {
      byProperty.set(entry.property, primary.value);
    }
  }
  const visited = new Set<CustomProperty>();
  let current: StyleValue = value;
  while (current.type === "var") {
    const customProperty = `--${current.value}` as CustomProperty;
    if (visited.has(customProperty)) {
      return current.fallback ?? current;
    }
    visited.add(customProperty);
    const resolved = byProperty.get(customProperty);
    if (resolved === undefined) {
      return current.fallback ?? current;
    }
    current = resolved;
  }
  return current;
};

const getProjectCssVarsTextMap = (
  variables: ReadonlyArray<StyleManagerCssVariableEntry>
): Map<string, string> => {
  const map = new Map<string, string>();
  for (const entry of variables) {
    const resolved = resolveStyleManagerValuePreview(
      entry.definitions[0]?.value,
      variables
    );
    if (resolved !== undefined) {
      map.set(entry.property, toValue(resolved));
    }
  }
  return map;
};

export const $styleManagerCssVarsTextMap = computed(
  $styleManagerCssVariables,
  getProjectCssVarsTextMap
);

/**
 * Resolve the active theme for a target scope:
 * - Site-wide document root (`instanceId` omitted or `ROOT_INSTANCE_ID`):
 *   resolves `activeThemeId` from `themes`.
 * - Section element (`instanceId` provided): resolves the theme matching the
 *   element's static `data-theme` string prop.
 */
export const getThemeForInstance = <
  T extends Pick<StyleManagerTheme, "id" | "name">,
>({
  props,
  themes,
  activeThemeId,
  instanceId,
}: {
  props: Props;
  themes: ReadonlyArray<T>;
  activeThemeId?: string;
  instanceId?: Instance["id"];
}): T | undefined => {
  if (instanceId === undefined || instanceId === ROOT_INSTANCE_ID) {
    if (activeThemeId === undefined) {
      return undefined;
    }
    return themes.find((theme) => theme.id === activeThemeId);
  }
  for (const prop of props.values()) {
    if (
      prop.instanceId === instanceId &&
      prop.name === THEME_ATTRIBUTE_NAME &&
      prop.type === "string"
    ) {
      const value = prop.value.trim();
      return themes.find((theme) => theme.name === value);
    }
  }
  return undefined;
};

/**
 * Resolve the theme an instance inherits from its nearest ancestor with a
 * static `data-theme` prop, falling back to the site root `activeThemeId`.
 * `selector` is child-first: `[instanceId, parentId, ..., bodyId]`.
 */
export const getInheritedThemeForSelector = <
  T extends Pick<StyleManagerTheme, "id" | "name">,
>({
  selector,
  props,
  themes,
  activeThemeId,
}: {
  selector: ReadonlyArray<Instance["id"]> | undefined;
  props: Props;
  themes: ReadonlyArray<T>;
  activeThemeId?: string;
}): T | undefined => {
  if (selector !== undefined) {
    for (let index = 1; index < selector.length; index += 1) {
      const ancestorId = selector[index];
      if (ancestorId === undefined) {
        continue;
      }
      const ancestorTheme = getThemeForInstance({
        props,
        themes,
        activeThemeId,
        instanceId: ancestorId,
      });
      if (ancestorTheme !== undefined) {
        return ancestorTheme;
      }
    }
  }
  return getThemeForInstance({
    props,
    themes,
    activeThemeId,
  });
};
