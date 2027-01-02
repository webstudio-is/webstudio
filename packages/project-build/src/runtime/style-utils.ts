import { z } from "zod";
import {
  generateStyleMap,
  getKeyframesName,
  hyphenateProperty,
  isKeyframesProperty,
  isStatelessKeyframesState,
  isValidKeyframeOffset,
  isValidKeyframesName,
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
  StyleManagerData,
  StyleSource,
  StyleSources,
  StyleSourceSelection,
  StyleSourceSelections,
} from "@webstudio-is/sdk";

export const KEYFRAMES_VALUE_REQUIRES_AT_KEYFRAMES_ERROR =
  "Keyframes style value requires a @keyframes property";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && Array.isArray(value) === false;

export const isKeyframesStyleValue = (
  value: unknown
): value is { type: "keyframes" } & Record<string, unknown> =>
  isRecord(value) && value.type === "keyframes";

const normalizeKeyframeStopProperty = (property: string): string => {
  if (property.startsWith("--") || isKeyframesProperty(property)) {
    return property;
  }
  if (property.includes("-")) {
    return property.toLowerCase();
  }
  return hyphenateProperty(property);
};

export function normalizeKeyframesValue(value: KeyframesValue): KeyframesValue;
export function normalizeKeyframesValue(value: StyleValue): StyleValue;
export function normalizeKeyframesValue(value: unknown): unknown;
export function normalizeKeyframesValue(value: unknown): unknown {
  if (
    isKeyframesStyleValue(value) === false ||
    Array.isArray(value.value) === false
  ) {
    return value;
  }
  return {
    ...value,
    value: value.value.map((keyframe) => {
      if (isRecord(keyframe) === false || isRecord(keyframe.styles) === false) {
        return keyframe;
      }
      return {
        ...keyframe,
        styles: Object.fromEntries(
          Object.entries(keyframe.styles).map(([stopProperty, stopValue]) => [
            normalizeKeyframeStopProperty(stopProperty),
            stopValue,
          ])
        ),
      };
    }),
  };
}

const parseGeneratedNonKeyframesDeclaration = (
  property: string,
  value: StyleValue
): {
  declaration?: { property: string; value: string };
  errors: string[];
} => {
  if (isKeyframesProperty(property)) {
    return { errors: ["Nested keyframes are not allowed"] };
  }
  if (value.type === "keyframes") {
    return { errors: [KEYFRAMES_VALUE_REQUIRES_AT_KEYFRAMES_ERROR] };
  }
  const declarationCss = generateStyleMap(new Map([[property, value]]));
  return parseSingleCssDeclaration(declarationCss, hyphenateProperty(property));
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
    const name = getKeyframesName(property);
    if (isValidKeyframesName(name) === false) {
      return { errors: [`Invalid keyframes name "${name}"`] };
    }
    if (value.type !== "keyframes") {
      return { errors: ["Expected keyframes style value"] };
    }
    for (const keyframe of value.value) {
      if (
        keyframe.offset !== undefined &&
        isValidKeyframeOffset(keyframe.offset) === false
      ) {
        return { errors: ["Invalid keyframe offset"] };
      }
      for (const [stopProperty, stopValue] of Object.entries(keyframe.styles)) {
        const stopResult = parseGeneratedNonKeyframesDeclaration(
          stopProperty,
          stopValue
        );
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
  return parseGeneratedNonKeyframesDeclaration(property, value);
};

export const keyframesRenameInput = z.object({
  oldName: z.string().min(1),
  newName: z.string().min(1),
});

export type AnimationRename = z.infer<typeof keyframesRenameInput>;

export const getAnimationName = (name: string, names: ReadonlySet<string>) =>
  names.has(name)
    ? getUniqueNameWithSuffix(name, names, { separator: " ", start: 2 })
    : name;

export const getAnimationSelectionName = (
  entries: readonly { name?: string }[],
  index: number
) => {
  const entry = entries[index];
  if (!entry) {
    return "";
  }
  const names = new Set(
    entries.filter((_, i) => i !== index).map((item) => item.name?.trim() ?? "")
  );
  return getAnimationName(entry.name?.trim() || String(index + 1), names);
};
import type { BuilderPatch } from "../contracts/patch";

export const getUniqueNameWithSuffix = (
  name: string,
  existingNames: Iterable<string>,
  { separator = "-", start = 1 } = {}
) => {
  const prefix = `${name}${separator}`;
  let maxCounter = start - 1;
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
  return `${prefix}${maxCounter + 1}`;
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
  callback: (value: StyleValue, path?: (string | number)[]) => void,
  path?: (string | number)[]
) => {
  callback(value, path);
  const visit = (child: StyleValue, ...segments: (string | number)[]) => {
    traverseStyleValue(child, callback, path && [...path, ...segments]);
  };
  switch (value.type) {
    case "var":
      if (value.fallback) {
        visit(value.fallback, "fallback");
      }
      return;
    case "function":
      visit(value.args, "args");
      return;
    case "tuple":
    case "layers":
      for (const [index, item] of value.value.entries()) {
        visit(item, value.type, index);
      }
      return;
    case "shadow":
      visit(value.offsetX, "offsetX");
      visit(value.offsetY, "offsetY");
      if (value.blur) {
        visit(value.blur, "blur");
      }
      if (value.spread) {
        visit(value.spread, "spread");
      }
      if (value.color) {
        visit(value.color, "color");
      }
      return;
    case "color":
      if (typeof value.alpha === "object") {
        visit(value.alpha, "alpha");
      }
      return;
    case "keyframes":
      for (const [index, keyframe] of value.value.entries()) {
        for (const [property, stopValue] of Object.entries(keyframe.styles)) {
          visit(stopValue, "value", index, "styles", property);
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
    if (property !== undefined && styleDecl.property !== property) {
      continue;
    }
    if (
      propertyFilter !== undefined &&
      styleDecl.property.includes(propertyFilter) === false
    ) {
      continue;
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

export const createStyleManagerTokenPrunePatches = ({
  styleManager,
  deletedTokenIds,
}: {
  styleManager: StyleManagerData;
  deletedTokenIds: ReadonlySet<StyleSource["id"]>;
}): BuilderPatch[] => {
  const patches: BuilderPatch[] = [];
  if (deletedTokenIds.size === 0) {
    return patches;
  }

  for (const [groupIndex, group] of styleManager.groups.entries()) {
    const nextTokenIds = group.tokenIds.filter(
      (tokenId) => deletedTokenIds.has(tokenId) === false
    );
    if (nextTokenIds.length !== group.tokenIds.length) {
      patches.push({
        op: "replace",
        path: ["groups", groupIndex, "tokenIds"],
        value: nextTokenIds,
      });
    }
  }

  for (const [themeIndex, theme] of styleManager.themes.entries()) {
    const nextTokenIds = theme.tokenIds.filter(
      (tokenId) => deletedTokenIds.has(tokenId) === false
    );
    if (nextTokenIds.length !== theme.tokenIds.length) {
      patches.push({
        op: "replace",
        path: ["themes", themeIndex, "tokenIds"],
        value: nextTokenIds,
      });
    }
  }

  return patches;
};
