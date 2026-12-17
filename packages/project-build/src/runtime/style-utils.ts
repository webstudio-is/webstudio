import {
  generateStyleMap,
  getKeyframesId,
  hyphenateProperty,
  isGlobalKeyframesValue,
  isKeyframesProperty,
  isStatelessKeyframesState,
  isValidKeyframesName,
  toKeyframesProperty,
  toValue,
  type KeyframesValue,
  type StyleProperty,
  type StyleValue,
} from "@webstudio-is/css-engine";
import {
  camelCaseProperty,
  cssTryParseValue,
  parseCssValue,
  parseSingleCssDeclaration,
  type ParsedStyleDecl,
} from "@webstudio-is/css-data";
import { generate, walk, type CssNode } from "css-tree";
import type {
  Instance,
  Styles,
  StyleDecl,
  StyleSource,
  StyleSources,
  StyleSourceSelection,
  StyleSourceSelections,
} from "@webstudio-is/sdk";

export const KEYFRAMES_VALUE_REQUIRES_AT_KEYFRAMES_ERROR =
  "Keyframes style value requires a @keyframes property";

export const isKeyframesStyleValue = (value: unknown): boolean =>
  typeof value === "object" &&
  value !== null &&
  (value as { type?: unknown }).type === "keyframes";

export const normalizeKeyframesValue = <T>(value: T): T => {
  if (
    isKeyframesStyleValue(value) === false ||
    Array.isArray((value as { value?: unknown }).value) === false
  ) {
    return value;
  }
  const keyframes = value as unknown as KeyframesValue;
  return {
    ...keyframes,
    value: keyframes.value.map((keyframe) => {
      if (
        typeof keyframe !== "object" ||
        keyframe === null ||
        Array.isArray(keyframe) ||
        typeof keyframe.styles !== "object" ||
        keyframe.styles === null ||
        Array.isArray(keyframe.styles)
      ) {
        return keyframe;
      }
      return {
        ...keyframe,
        styles: Object.fromEntries(
          Object.entries(keyframe.styles).map(([stopProperty, stopValue]) => [
            camelCaseProperty(stopProperty as StyleDecl["property"]),
            stopValue,
          ])
        ),
      };
    }),
  } as unknown as T;
};

export const parseGeneratedStyleDeclaration = ({
  property,
  value,
  state,
}: Pick<StyleDecl, "property" | "value" | "state">): {
  declaration?: { property: string; value: string };
  errors: string[];
} => {
  if (isKeyframesProperty(property)) {
    if (isStatelessKeyframesState(state) === false) {
      return {
        errors: ["Keyframes declarations cannot have a state selector"],
      };
    }
    const id = getKeyframesId(property);
    if (isValidKeyframesName(id) === false) {
      return { errors: [`Invalid keyframes name "${id}"`] };
    }
    if (value.type !== "keyframes") {
      return { errors: ["Expected keyframes style value"] };
    }
    if (
      value.name !== undefined &&
      isValidKeyframesName(value.name) === false
    ) {
      return { errors: [`Invalid keyframes name "${value.name}"`] };
    }
    for (const keyframe of value.value) {
      if (
        keyframe.offset !== undefined &&
        (Number.isFinite(keyframe.offset) === false ||
          keyframe.offset < 0 ||
          keyframe.offset > 1)
      ) {
        return { errors: ["Invalid keyframe offset"] };
      }
      for (const [stopProperty, stopValue] of Object.entries(keyframe.styles)) {
        if (isKeyframesProperty(stopProperty)) {
          return { errors: ["Nested keyframes are not allowed"] };
        }
        const stopResult = parseGeneratedStyleDeclaration({
          property: stopProperty as StyleDecl["property"],
          value: stopValue,
        });
        if (stopResult.errors.length > 0) {
          return stopResult;
        }
      }
    }
    return {
      declaration: { property, value: toValue(value) },
      errors: [],
    };
  }
  if (value.type === "keyframes") {
    return { errors: [KEYFRAMES_VALUE_REQUIRES_AT_KEYFRAMES_ERROR] };
  }
  const declarationCss = generateStyleMap(new Map([[property, value]]));
  return parseSingleCssDeclaration(declarationCss, hyphenateProperty(property));
};

export const getUniqueNameWithSuffix = (
  name: string,
  existingNames: Iterable<string>
) => {
  const prefix = `${name}-`;
  let maxCounter = 0;
  for (const existingName of existingNames) {
    if (existingName === name) {
      continue;
    }
    if (existingName.startsWith(prefix) === false) {
      continue;
    }
    const suffix = existingName.slice(prefix.length);
    const counter = Number(suffix);
    if (
      Number.isInteger(counter) &&
      counter > 0 &&
      String(counter) === suffix
    ) {
      maxCounter = Math.max(maxCounter, counter);
    }
  }
  return `${name}-${maxCounter + 1}`;
};

export const mapParsedCssStyles = (
  declarations: Iterable<ParsedStyleDecl>,
  getContext: (
    declaration: ParsedStyleDecl
  ) =>
    | (Pick<StyleDecl, "styleSourceId" | "breakpointId"> &
        Partial<Pick<StyleDecl, "value" | "state">>)
    | undefined
): StyleDecl[] => {
  const styles: StyleDecl[] = [];
  for (const declaration of declarations) {
    const context = getContext(declaration);
    if (context === undefined) {
      continue;
    }
    styles.push({
      property: camelCaseProperty(declaration.property),
      value: declaration.value,
      ...(declaration.state ? { state: declaration.state } : {}),
      ...context,
    });
  }
  return styles;
};

const mapCssValueNodes = (
  value: string,
  mapNode: (node: CssNode) => boolean
) => {
  const active = new Set<string>();
  const map = (text: string): string => {
    if (active.has(text)) {
      return text;
    }
    active.add(text);
    const parsed = cssTryParseValue(text);
    if (parsed === undefined) {
      active.delete(text);
      return text;
    }
    let changed = false;
    walk(parsed, (node) => {
      changed = mapNode(node) || changed;
      if (node.type === "Raw") {
        const replacement = map(node.value);
        if (replacement !== node.value) {
          node.value = replacement;
          changed = true;
        }
      }
    });
    active.delete(text);
    return changed ? generate(parsed) : text;
  };
  return map(value);
};

export const mapCssValueUrls = (
  value: string,
  mapUrl: (url: string) => string | undefined
) =>
  mapCssValueNodes(value, (node) => {
    if (node.type !== "Url") {
      return false;
    }
    const replacement = mapUrl(node.value);
    if (replacement === undefined || replacement === node.value) {
      return false;
    }
    node.value = replacement;
    return true;
  });

export const mapCssValueVariables = (
  value: string,
  mapName: (name: string) => string | undefined
) =>
  mapCssValueNodes(value, (node) => {
    if (node.type !== "Function" || node.name !== "var") {
      return false;
    }
    const name = node.children.first;
    if (name?.type !== "Identifier" || !name.name.startsWith("--")) {
      return false;
    }
    const replacement = mapName(name.name);
    if (replacement === undefined || replacement === name.name) {
      return false;
    }
    name.name = replacement;
    return true;
  });

export const traverseStyleValue = (
  value: StyleValue,
  callback: (value: StyleValue) => void
) => {
  callback(value);
  switch (value.type) {
    case "var":
      if (value.fallback) {
        traverseStyleValue(value.fallback, callback);
      }
      return;
    case "function":
      traverseStyleValue(value.args, callback);
      return;
    case "tuple":
    case "layers":
      for (const item of value.value) {
        traverseStyleValue(item, callback);
      }
      return;
    case "shadow":
      traverseStyleValue(value.offsetX, callback);
      traverseStyleValue(value.offsetY, callback);
      if (value.blur) {
        traverseStyleValue(value.blur, callback);
      }
      if (value.spread) {
        traverseStyleValue(value.spread, callback);
      }
      if (value.color) {
        traverseStyleValue(value.color, callback);
      }
      return;
    case "color":
      if (typeof value.alpha === "object") {
        traverseStyleValue(value.alpha, callback);
      }
      return;
    case "keyframes":
      for (const keyframe of value.value) {
        for (const stopValue of Object.values(keyframe.styles)) {
          traverseStyleValue(stopValue, callback);
        }
      }
      return;
    case "fontFamily":
    case "image":
    case "unit":
    case "keyword":
    case "unparsed":
    case "invalid":
    case "unset":
    case "rgb":
    case "guaranteedInvalid":
      return;
  }
  value satisfies never;
};

export const collectFontFamiliesFromStyleValue = (value: StyleValue) => {
  const fontFamilies = new Set<string>();
  traverseStyleValue(value, (item) => {
    if (item.type === "fontFamily") {
      for (const fontFamily of item.value) {
        fontFamilies.add(fontFamily);
      }
    }
  });
  return fontFamilies;
};

export const collectFontFamiliesFromStyleDecls = <
  Declaration extends Pick<StyleDecl, "value"> &
    Partial<Pick<StyleDecl, "property">>,
>(
  styles: Iterable<Declaration>,
  onFamily?: (
    family: string,
    styleDecl: Declaration,
    fromVariable: boolean
  ) => void,
  onVariableDefinition?: (styleDecl: Declaration) => void
) => {
  const fontFamilies = new Set<string>();
  const customProperties = new Map<string, Declaration[]>();
  const declarations = Array.from(styles);
  for (const styleDecl of declarations) {
    if (styleDecl.property?.startsWith("--")) {
      const values = customProperties.get(styleDecl.property) ?? [];
      values.push(styleDecl);
      customProperties.set(styleDecl.property, values);
    }
  }

  for (const styleDecl of declarations) {
    const families = new Map<string, boolean>();
    const addFamily = (family: string, fromVariable: boolean) => {
      families.set(family, fromVariable || families.get(family) === true);
    };
    if (styleDecl.property === "fontFamily") {
      const visitedVariables = new Set<string>();
      const collectFromVariable = (
        value: StyleValue,
        fromVariable: boolean
      ) => {
        traverseStyleValue(value, (item) => {
          if (item.type === "fontFamily") {
            for (const family of item.value) {
              addFamily(family, fromVariable);
            }
          }
          if (item.type === "unparsed") {
            const parsed = parseCssValue("font-family", item.value);
            if (parsed.type !== "unparsed") {
              collectFromVariable(parsed, fromVariable);
            }
          }
          if (item.type === "var") {
            const name = `--${item.value}`;
            if (visitedVariables.has(name)) {
              return;
            }
            visitedVariables.add(name);
            for (const definition of customProperties.get(name) ?? []) {
              onVariableDefinition?.(definition);
              collectFromVariable(definition.value, true);
            }
          }
        });
      };
      collectFromVariable(styleDecl.value, false);
    } else {
      for (const family of collectFontFamiliesFromStyleValue(styleDecl.value)) {
        addFamily(family, false);
      }
    }
    for (const [family, fromVariable] of families) {
      fontFamilies.add(family);
      onFamily?.(family, styleDecl, fromVariable);
    }
  }
  return fontFamilies;
};

const gridPlacementProperties: ReadonlySet<StyleProperty> = new Set([
  "gridColumnStart",
  "gridColumnEnd",
  "gridRowStart",
  "gridRowEnd",
]);

export const isAutoGridPlacement = ({
  styles,
  styleSources,
  styleSourceSelections,
  instanceId,
}: {
  styles: Styles;
  styleSources: StyleSources;
  styleSourceSelections: StyleSourceSelections;
  instanceId: Instance["id"];
}): boolean => {
  const selection = styleSourceSelections.get(instanceId);
  if (selection === undefined) {
    return true;
  }
  const localIds = new Set<StyleSource["id"]>();
  for (const id of selection.values) {
    if (styleSources.get(id)?.type === "local") {
      localIds.add(id);
    }
  }
  if (localIds.size === 0) {
    return true;
  }
  for (const styleDecl of styles.values()) {
    if (localIds.has(styleDecl.styleSourceId) === false) {
      continue;
    }
    if (gridPlacementProperties.has(styleDecl.property) === false) {
      continue;
    }
    if (
      styleDecl.value.type === "keyword" &&
      styleDecl.value.value === "auto"
    ) {
      continue;
    }
    return false;
  }
  return true;
};

export const resetGridChildPlacement = ({
  styles,
  styleSources,
  styleSourceSelections,
  instanceId,
}: {
  styles: Styles;
  styleSources: StyleSources;
  styleSourceSelections: StyleSourceSelections;
  instanceId: Instance["id"];
}) => {
  const selection = styleSourceSelections.get(instanceId);
  if (selection === undefined) {
    return;
  }
  const localIds = new Set<StyleSource["id"]>();
  for (const id of selection.values) {
    if (styleSources.get(id)?.type === "local") {
      localIds.add(id);
    }
  }
  for (const [key, styleDecl] of styles) {
    if (localIds.has(styleDecl.styleSourceId) === false) {
      continue;
    }
    if (gridPlacementProperties.has(styleDecl.property)) {
      styles.delete(key);
    }
  }
};

export const serializeStyleDeclarations = ({
  styles,
  styleSources,
  styleSourceSelections,
  instanceIds,
  breakpoint,
  state,
  property,
  propertyFilter,
  includeTokens,
}: {
  styles: Iterable<StyleDecl>;
  styleSources: Iterable<StyleSource>;
  styleSourceSelections: Iterable<StyleSourceSelection>;
  instanceIds?: Set<Instance["id"]>;
  breakpoint?: string;
  state?: string;
  property?: string;
  propertyFilter?: string;
  includeTokens?: boolean;
}) => {
  const sourceById = new Map(
    Array.from(styleSources, (styleSource) => [styleSource.id, styleSource])
  );
  const selectionsBySource = new Map<StyleSource["id"], Instance["id"][]>();
  for (const selection of styleSourceSelections) {
    for (const styleSourceId of selection.values) {
      const list = selectionsBySource.get(styleSourceId) ?? [];
      list.push(selection.instanceId);
      selectionsBySource.set(styleSourceId, list);
    }
  }

  const declarations = [];
  for (const styleDecl of styles) {
    if (breakpoint !== undefined && styleDecl.breakpointId !== breakpoint) {
      continue;
    }
    if (state !== undefined && styleDecl.state !== state) {
      continue;
    }
    if (property !== undefined) {
      const matchesProperty =
        styleDecl.property === property ||
        (isKeyframesProperty(property) &&
          isGlobalKeyframesValue(styleDecl.value) &&
          styleDecl.value.name === getKeyframesId(property));
      if (matchesProperty === false) {
        continue;
      }
    }
    if (propertyFilter !== undefined) {
      const matchesPropertyFilter =
        styleDecl.property.includes(propertyFilter) ||
        (isKeyframesProperty(styleDecl.property) &&
          isGlobalKeyframesValue(styleDecl.value) &&
          toKeyframesProperty(styleDecl.value.name).includes(propertyFilter));
      if (matchesPropertyFilter === false) {
        continue;
      }
    }
    const source = sourceById.get(styleDecl.styleSourceId);
    if (source?.type === "token" && includeTokens !== true) {
      continue;
    }
    const selectedInstanceIds =
      selectionsBySource.get(styleDecl.styleSourceId) ?? [];
    for (const instanceId of selectedInstanceIds) {
      if (instanceIds !== undefined && instanceIds.has(instanceId) === false) {
        continue;
      }
      declarations.push({
        instanceId,
        styleSourceId: styleDecl.styleSourceId,
        property: styleDecl.property,
        value: styleDecl.value,
        breakpoint: styleDecl.breakpointId,
        state: styleDecl.state,
        source: source?.type ?? "local",
      });
    }
  }
  return declarations;
};
