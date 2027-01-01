import { generate, walk, List, type CssNode } from "css-tree";
import type { HtmlTags } from "@webstudio-is/html-data";
import {
  camelCaseProperty,
  cssTryParseValue,
  html,
  parseCssVar,
  propertiesData,
  isPseudoElement,
  validateSelector,
} from "@webstudio-is/css-data";
import {
  isKeyframesProperty,
  isLayerValueItem,
  isTupleValueItem,
  type LayerValueItem,
  type ShadowValue,
  type StyleValue,
  type TupleValueItem,
  type VarFallback,
  type VarValue,
  type CssProperty,
  toValue,
} from "@webstudio-is/css-engine";
import {
  type Instance,
  type StyleDecl,
  type StyleManagerMode,
  type StyleSourceSelections,
  type Styles,
  canonicalizeModeIds,
  compareModeConditionPrecedence,
  getModeConditionKey,
  getStyleDeclKey,
} from "@webstudio-is/sdk";

/**
 *
 * use cases where computing is called
 *
 * 1. compiler
 *
 * put the whole tree into the model once
 * lazily compute each point in the tree reusing cached cascaded values
 *
 * 2. builder style panel
 *
 * property is updated within some point in the tree
 * invalidate only changed properties in model
 * lazily recompute changed properties
 *
 * custom property or color is updated within some point in the tree
 * invalidate dependent properties in model
 * lazily recompute changed and dependent properties
 *
 * any selection is changed
 * invalidate model
 * lazily recompute all properties
 *
 */

type InstanceSelector = string[];

export type StyleValueSourceColor =
  | "default"
  | "preset"
  | "remote"
  | "local"
  | "overwritten";

export type StyleValueSource = {
  name: StyleValueSourceColor;
  instanceId?: Instance["id"];
  styleSourceId?: StyleDecl["styleSourceId"];
  state?: StyleDecl["state"];
  breakpointId?: StyleDecl["breakpointId"];
  modes?: string[];
};

/**
 * model contains all data and cache of computed styles
 * and manages reactive subscriptions
 */
export type StyleObjectModel = {
  styles: Styles;
  nestedTagStyles: Map<string, Map<string, StyleDecl>>;
  styleSourceSelections: StyleSourceSelections;
  styleSourceSelectionOrder: Map<Instance["id"], number>;
  tagStyleIds: Map<string, StyleDecl["styleSourceId"]>;
  // component:tag:state:property
  presetStyles: Map<string, StyleValue>;
  instanceTags: Map<Instance["id"], HtmlTags>;
  instanceComponents: Map<Instance["id"], Instance["component"]>;
  /**:
   * all currently matching and ordered breakpoints
   */
  matchingBreakpoints: StyleDecl["breakpointId"][];
  /**
   * all currently matching and ordered breakpointsgg
   */
  matchingStates: Set<string>;
  matchingStatesByInstanceId?: Map<Instance["id"], Set<string>>;
  /** Project mode definitions in cascade precedence order (later wins). */
  modes?: readonly StyleManagerMode[];
  /** Currently selected global editing mode IDs. */
  selectedModeIds?: readonly string[];
  /** Effective active mode IDs per instance (accounting for section overrides). */
  activeModeIdsByInstanceId?: ReadonlyMap<Instance["id"], readonly string[]>;
  /** Editors show the selected declaration. Previews need the winning value,
   * including when resolving inherited and nested custom properties. */
  preferSelectedDeclaration?: boolean;
};

export const getPresetStyleDeclKey = ({
  component,
  tag,
  state,
  property,
}: {
  component: string;
  tag: string;
  state?: string;
  property: CssProperty;
}) => `${component}:${tag}:${state ?? ""}:${property}`;

export const indexNestedTagStyles = (styles: Styles) => {
  const byTag = new Map<string, Map<string, StyleDecl>>();
  for (const declaration of styles.values()) {
    if (!declaration.state?.startsWith(" ")) {
      continue;
    }
    const selector = validateSelector(declaration.state);
    if (!selector.success || selector.type !== "tag") {
      continue;
    }
    const tag = selector.tag.toLowerCase();
    let declarations = byTag.get(tag);
    if (declarations === undefined) {
      declarations = new Map();
      byTag.set(tag, declarations);
    }
    declarations.set(
      getStyleDeclKey({
        ...declaration,
        state: ` ${tag}${selector.condition}`,
      }),
      declaration
    );
  }
  return byTag;
};

export const indexStyleSourceSelectionOrder = (
  selections: StyleSourceSelections
) => {
  const order = new Map<Instance["id"], number>();
  let index = 0;
  for (const instanceId of selections.keys()) {
    order.set(instanceId, index++);
  }
  return order;
};

/**
 *
 * Standard specificity is defined as ID-CLASS-TYPE.
 * Though webstudio does not rely on these and also
 * cannot rely on order of declarations.
 *
 * Instead webstudio define own specificity format
 * LAYER-STATE-BREAKPOINT-STYLESOURCE
 *
 * LAYER is similar to @layer and allows to group parts of styles like browser, preset, user styles
 * and preset states are wrapped with :where to avoid specificity increasing
 * in the future can be replaced with actual cascade laters
 * Declaration with selected STATE gets 2, with any other STATE gets 1
 * Declaration BREAKPOINT is its position in ordered list
 * Declaration STYLESOURCE is its position in predefined list
 * excluding everything after selected STYLESOURCE
 *
 */
const getCascadedValue = ({
  model,
  instanceId,
  ancestorIds = [],
  styleSourceId: selectedStyleSourceId,
  state: selectedState,
  property,
  forPseudoElement = false,
}: {
  model: StyleObjectModel;
  instanceId: Instance["id"];
  ancestorIds?: Instance["id"][];
  styleSourceId?: StyleDecl["styleSourceId"];
  state?: StyleDecl["state"];
  property: CssProperty;
  forPseudoElement?: boolean;
}) => {
  const {
    styles,
    nestedTagStyles,
    styleSourceSelections,
    styleSourceSelectionOrder,
    tagStyleIds,
    presetStyles,
    instanceTags,
    instanceComponents,
    matchingBreakpoints,
  } = model;
  const matchingStates = model.matchingStatesByInstanceId
    ? (model.matchingStatesByInstanceId.get(instanceId) ?? new Set<string>())
    : model.matchingStates;
  const tag = instanceTags.get(instanceId);
  const component = instanceComponents.get(instanceId);
  let selectedIndex = -1;
  let selectedTagStyleSource: StyleValueSource | undefined;
  // store the source of latest value
  let source: StyleValueSource = { name: "default" };

  // https://drafts.csswg.org/css-cascade-5/#declared
  const declaredValues: StyleValue[] = [];

  // browser styles - pseudo-elements don't inherit browser styles from parent
  if (tag && !forPseudoElement) {
    const key = `${tag}:${property}`;
    const browserValue = html.get(key);
    if (browserValue) {
      declaredValues.push(browserValue);
    }
  }

  const states = new Set<undefined | string>();

  // When computing for a pseudo-element, only include the pseudo-element state itself
  // This prevents cascading of properties from the parent element
  if (forPseudoElement) {
    if (selectedState) {
      states.add(selectedState);
    }
  } else {
    // Original behavior for non-pseudo-elements
    // allow stateless to be overwritten
    states.add(undefined);
    for (const state of matchingStates) {
      states.add(state);
    }
    // move selected state in the end if already present in matching states
    if (selectedState) {
      states.delete(selectedState);
      states.add(selectedState);
    }
  }

  // preset component styles
  if (component && tag) {
    for (const state of states) {
      const key = getPresetStyleDeclKey({
        component,
        tag,
        state,
        property,
      });
      const styleValue = presetStyles.get(key);
      if (styleValue) {
        source = { name: "preset", state, instanceId };
        declaredValues.push(styleValue);
      }
    }
  }

  // user styles
  const styleSourceIds = styleSourceSelections.get(instanceId)?.values ?? [];
  const tagStyleId = tag ? tagStyleIds.get(tag) : undefined;
  const nestedStyles = tag ? nestedTagStyles.get(tag) : undefined;
  selectedStyleSourceId ??= styleSourceIds.at(-1);
  const projectModes = model.modes ?? [];
  const selectedModeKey = getModeConditionKey(model.selectedModeIds);
  const effectiveActiveModeIds =
    model.activeModeIdsByInstanceId?.get(instanceId) ??
    model.selectedModeIds ??
    [];
  // Build ordered non-empty subsets of effectiveActiveModeIds (sorted by arity
  // then defined mode order) so single modes precede combined modes and later
  // defined modes win ties, matching CSS @scope cascade order.
  const orderedModeConditions: Array<string[] | undefined> = [undefined];
  if (effectiveActiveModeIds.length > 0 && projectModes.length > 0) {
    const active = canonicalizeModeIds(effectiveActiveModeIds);
    const subsets: string[][] = [];
    const totalMasks = 1 << Math.min(active.length, 6);
    for (let mask = 1; mask < totalMasks; mask += 1) {
      const subset: string[] = [];
      for (let bit = 0; bit < active.length && bit < 6; bit += 1) {
        if ((mask & (1 << bit)) !== 0) {
          subset.push(active[bit]);
        }
      }
      subsets.push(canonicalizeModeIds(subset));
    }
    subsets.sort((left, right) =>
      compareModeConditionPrecedence(left, right, projectModes)
    );
    orderedModeConditions.push(...subsets);
  }
  const addDeclaration = ({
    styleSourceId,
    breakpointId,
    state,
    sourceInstanceId,
    modes,
  }: {
    styleSourceId: string;
    breakpointId: string;
    state?: string;
    sourceInstanceId: string;
    modes?: string[];
  }) => {
    const key = getStyleDeclKey({
      styleSourceId,
      breakpointId,
      state,
      modes,
      property: camelCaseProperty(property),
    });
    const styleDecl =
      (modes === undefined ? nestedStyles?.get(key) : undefined) ??
      styles.get(key);
    const isSelected =
      model.preferSelectedDeclaration !== false &&
      sourceInstanceId === instanceId &&
      styleSourceId === selectedStyleSourceId &&
      state === selectedState &&
      getModeConditionKey(modes) === selectedModeKey;
    if (isSelected) {
      selectedIndex = styleDecl ? declaredValues.length : -1;
    }
    if (!styleDecl) {
      if (isSelected && styleSourceId === tagStyleId) {
        selectedTagStyleSource = undefined;
      }
      return;
    }
    const declarationSource: StyleValueSource = {
      name: "remote",
      instanceId: sourceInstanceId,
      styleSourceId,
      state: styleDecl.state,
      breakpointId,
      ...(styleDecl.modes && styleDecl.modes.length > 0
        ? { modes: styleDecl.modes }
        : {}),
    };
    if (isSelected && styleSourceId === tagStyleId) {
      selectedTagStyleSource = declarationSource;
    }
    source = declarationSource;
    declaredValues.push(styleDecl.value);
  };
  // Within each state, resolve all Tag breakpoints before instance styles.
  // Instance selectors then win over Tag selectors across breakpoints.
  const ancestorSelections = ancestorIds
    .filter((id) => styleSourceSelections.has(id))
    .sort(
      (a, b) =>
        (styleSourceSelectionOrder.get(a) ?? 0) -
        (styleSourceSelectionOrder.get(b) ?? 0)
    );
  for (const state of states) {
    if (tag) {
      const descendantState = ` ${tag}${state ?? ""}`;
      for (const breakpointId of matchingBreakpoints) {
        for (const modes of orderedModeConditions) {
          // Global Tag CSS follows breakpoint and source order. Within one
          // source, the nested rule is emitted before the tag's own rule.
          for (const [sourceTag, styleSourceId] of tagStyleIds) {
            const ancestorId = ancestorIds.find(
              (id) => instanceTags.get(id) === sourceTag
            );
            if (ancestorId) {
              addDeclaration({
                styleSourceId,
                breakpointId,
                state: descendantState,
                sourceInstanceId: ancestorId,
                modes,
              });
            }
            if (sourceTag === tag) {
              addDeclaration({
                styleSourceId,
                breakpointId,
                state,
                sourceInstanceId: instanceId,
                modes,
              });
            }
          }
        }
      }
      // Attached Token and Local descendant rules follow the global Tag sheet.
      for (const breakpointId of matchingBreakpoints) {
        for (const modes of orderedModeConditions) {
          for (const ancestorId of ancestorSelections) {
            for (const ancestorSourceId of styleSourceSelections.get(ancestorId)
              ?.values ?? []) {
              addDeclaration({
                styleSourceId: ancestorSourceId,
                breakpointId,
                state: descendantState,
                sourceInstanceId: ancestorId,
                modes,
              });
            }
          }
        }
      }
    }
    for (const breakpointId of matchingBreakpoints) {
      for (const modes of orderedModeConditions) {
        for (const styleSourceId of styleSourceIds) {
          addDeclaration({
            styleSourceId,
            breakpointId,
            state,
            sourceInstanceId: instanceId,
            modes,
          });
        }
      }
    }
  }

  // https://drafts.csswg.org/css-cascade-5/#cascaded
  // when reset or unselected (-1) take last declared value
  const cascadedValue = declaredValues.at(selectedIndex);
  if (cascadedValue) {
    if (selectedStyleSourceId === tagStyleId && selectedTagStyleSource) {
      source = selectedTagStyleSource;
    }
    if (selectedIndex > -1) {
      // local when selected value is latest declared
      if (selectedIndex === declaredValues.length - 1) {
        source.name = "local";
      } else {
        source.name = "overwritten";
      }
    }
    return { value: cascadedValue, source };
  }
};

const matchKeyword = (styleValue: undefined | StyleValue, keyword: string) =>
  styleValue?.type === "keyword" && styleValue.value.toLowerCase() === keyword;

/**
 * stable invalid values to support caching
 */
const guaranteedInvalidValue: StyleValue = { type: "guaranteedInvalid" };
const invalidValue: StyleValue = { type: "invalid", value: "" };

const customPropertyData = {
  inherited: true,
  initial: guaranteedInvalidValue,
};

const keyframesPropertyData = {
  inherited: false,
  initial: guaranteedInvalidValue,
};

const invalidPropertyData = {
  inherited: false,
  initial: invalidValue,
};

const resolveShadowLength = (
  value: VarValue,
  mapper: (value: VarValue) => StyleValue
): ShadowValue["offsetX"] => {
  const resolved = mapper(value);
  return resolved.type === "unit" || resolved.type === "var" ? resolved : value;
};

const resolveShadowColor = (
  value: VarValue,
  mapper: (value: VarValue) => StyleValue
): NonNullable<ShadowValue["color"]> => {
  const resolved = mapper(value);
  return resolved.type === "color" ||
    resolved.type === "rgb" ||
    resolved.type === "keyword" ||
    resolved.type === "var"
    ? resolved
    : value;
};

const substituteVars = (
  styleValue: StyleValue,
  mapper: (value: VarValue) => StyleValue
): StyleValue => {
  if (styleValue.type === "var") {
    return mapper(styleValue);
  }
  if (styleValue.type === "shadow") {
    const newShadowValue = { ...styleValue };
    if (newShadowValue.offsetX.type === "var") {
      newShadowValue.offsetX = resolveShadowLength(
        newShadowValue.offsetX,
        mapper
      );
    }
    if (newShadowValue.offsetY.type === "var") {
      newShadowValue.offsetY = resolveShadowLength(
        newShadowValue.offsetY,
        mapper
      );
    }
    if (newShadowValue.blur?.type === "var") {
      newShadowValue.blur = resolveShadowLength(newShadowValue.blur, mapper);
    }
    if (newShadowValue.spread?.type === "var") {
      newShadowValue.spread = resolveShadowLength(
        newShadowValue.spread,
        mapper
      );
    }
    if (newShadowValue.color?.type === "var") {
      newShadowValue.color = resolveShadowColor(newShadowValue.color, mapper);
    }
    return newShadowValue;
  }
  // slightly optimize to not parse without variables
  if (styleValue.type === "unparsed" && styleValue.value.includes("var(")) {
    // parse, replace variables and serialize back to unparsed value
    const ast = cssTryParseValue(styleValue.value);
    if (ast) {
      walk(ast, {
        enter(node, item, list) {
          if (node.type === "Function" && node.name === "var") {
            const varValue = parseCssVar(node);
            if (varValue && item) {
              const newValue = mapper(varValue);
              list?.replace(
                item,
                List.createItem<CssNode>({
                  type: "Raw",
                  value: toValue(newValue),
                  loc: null,
                })
              );
            }
          }
        },
      });
      return {
        type: "unparsed",
        value: generate(ast),
      };
    }
    return styleValue;
  }
  if (
    styleValue.type === "color" &&
    typeof styleValue.alpha === "object" &&
    styleValue.alpha.type === "var"
  ) {
    const resolved = mapper(styleValue.alpha);
    // Keep as a number when the variable resolves to a numeric unit value
    const alpha = resolved.type === "unit" ? resolved.value : styleValue.alpha;
    return { ...styleValue, alpha };
  }
  if (styleValue.type === "layers") {
    return {
      ...styleValue,
      value: styleValue.value.map((item): LayerValueItem => {
        const substituted = substituteVars(item, mapper);
        return isLayerValueItem(substituted)
          ? substituted
          : { type: "unparsed", value: toValue(substituted) };
      }),
    };
  }
  if (styleValue.type === "tuple") {
    return {
      ...styleValue,
      value: styleValue.value.map((item): TupleValueItem => {
        const substituted = substituteVars(item, mapper);
        return isTupleValueItem(substituted)
          ? substituted
          : { type: "unparsed", value: toValue(substituted) };
      }),
    };
  }
  return styleValue;
};

export type ComputedStyleDecl<Property extends CssProperty = CssProperty> = {
  property: Property;
  source: StyleValueSource;
  cascadedValue: StyleValue;
  computedValue: StyleValue;
  usedValue: StyleValue;
  // @todo We will delete it once we have added additional filters to advanced panel and
  // don't need to differentiate this any more.
  listed?: boolean;
};

/**
 * follow value processing specification
 * https://drafts.csswg.org/css-cascade-5/#value-stages
 */
export const getComputedStyleDecl = <Property extends CssProperty>({
  model,
  instanceSelector = [],
  styleSourceId,
  state,
  property,
  customPropertiesGraph = new Map(),
}: {
  model: StyleObjectModel;
  instanceSelector?: InstanceSelector;
  styleSourceId?: StyleDecl["styleSourceId"];
  state?: StyleDecl["state"];
  property: Property;
  /**
   * for internal use only
   */
  customPropertiesGraph?: Map<Instance["id"], Set<CssProperty>>;
}): ComputedStyleDecl<Property> => {
  const isCustomProperty = property.startsWith("--");
  const isKeyframes = isKeyframesProperty(property);
  const propertyData = isCustomProperty
    ? customPropertyData
    : isKeyframes
      ? keyframesPropertyData
      : (propertiesData[property] ?? invalidPropertyData);
  const inherited = propertyData.inherited;
  const initialValue: StyleValue = propertyData.initial;
  let computedValue: StyleValue = initialValue;
  let cascadedValue: undefined | StyleValue;
  let source: StyleValueSource = { name: "default" };

  // Check if we're computing for a pseudo-element
  const computingForPseudoElement = state ? isPseudoElement(state) : false;

  // If computing for a pseudo-element, treat it as a virtual child instance
  // First compute the parent's value (without the pseudo-element state)
  // Then compute the pseudo-element's value with inheritance from parent
  if (computingForPseudoElement && instanceSelector.length > 0) {
    // Step 1: Compute parent's value without the pseudo-element state
    // Use a separate graph for parent lookup to avoid false cycle detection
    // (parent using var(--x) doesn't mean pseudo-element can't also use var(--x))
    const parentDecl = getComputedStyleDecl({
      model,
      instanceSelector,
      styleSourceId,
      state: undefined, // No state for parent
      property,
      customPropertiesGraph: new Map(),
    });

    // Step 2: Use parent's computed value as the inherited value for the pseudo-element
    const inheritedValue: StyleValue = parentDecl.computedValue;
    const inheritedSource: StyleValueSource =
      parentDecl.source.name === "local"
        ? { ...parentDecl.source, name: "remote" }
        : parentDecl.source;

    // Step 3: Get cascaded value for the pseudo-element itself
    const targetInstanceId = instanceSelector[0];
    const cascaded = getCascadedValue({
      model,
      instanceId: targetInstanceId,
      ancestorIds: instanceSelector.slice(1),
      styleSourceId,
      state,
      property,
      forPseudoElement: true, // Flag to only collect pseudo-element styles
    });

    cascadedValue = cascaded?.value;
    source = cascaded?.source ?? { name: "default" };

    // Step 4: Resolve specified value with inheritance from parent
    let specifiedValue: StyleValue = initialValue;

    // explicit defaulting
    // https://drafts.csswg.org/css-cascade-5/#defaulting-keywords
    if (matchKeyword(cascadedValue, "initial")) {
      specifiedValue = initialValue;
    } else if (
      matchKeyword(cascadedValue, "inherit") ||
      // treat currentcolor as inherit when used on color property
      // https://www.w3.org/TR/css-color-3/#currentColor-def
      (property === "color" && matchKeyword(cascadedValue, "currentcolor"))
    ) {
      specifiedValue = inheritedValue;
    } else if (matchKeyword(cascadedValue, "unset")) {
      if (inherited) {
        specifiedValue = inheritedValue;
      } else {
        specifiedValue = initialValue;
      }
    } else if (cascadedValue) {
      specifiedValue = cascadedValue;
    }
    // defaulting https://drafts.csswg.org/css-cascade-5/#defaulting
    else if (inherited) {
      specifiedValue = inheritedValue;
      cascadedValue = parentDecl.cascadedValue;
      source = inheritedSource;
    } else {
      specifiedValue = initialValue;
    }

    // https://drafts.csswg.org/css-cascade-5/#computed
    computedValue = specifiedValue;

    // Handle custom properties and var() substitution
    let usedCustomProperties = customPropertiesGraph.get(targetInstanceId);
    if (usedCustomProperties === undefined) {
      usedCustomProperties = new Set();
      customPropertiesGraph.set(targetInstanceId, usedCustomProperties);
    }

    let invalid = false;
    const parentUsedCustomProperties = usedCustomProperties;
    usedCustomProperties = new Set<CssProperty>(usedCustomProperties);
    customPropertiesGraph.set(targetInstanceId, usedCustomProperties);

    computedValue = substituteVars(computedValue, (varValue) => {
      const customProperty = `--${varValue.value}` as const;
      // https://www.w3.org/TR/css-variables-1/#cycles
      if (parentUsedCustomProperties.has(customProperty)) {
        invalid = true;
        return varValue;
      }
      usedCustomProperties.add(customProperty);

      const fallback: undefined | VarFallback = varValue.fallback;
      // Custom properties are always inherited, so look them up from parent (without state)
      const customPropertyValue = getComputedStyleDecl({
        model,
        instanceSelector,
        state: undefined, // Don't pass pseudo-element state for custom property lookup
        property: customProperty,
        customPropertiesGraph,
      });
      let replacement = customPropertyValue.computedValue;
      // https://www.w3.org/TR/css-variables-1/#invalid-variables
      if (
        replacement.type === "guaranteedInvalid" ||
        (isCustomProperty === false && replacement.type === "invalid")
      ) {
        if (inherited) {
          replacement = fallback ?? inheritedValue;
        } else {
          replacement = fallback ?? initialValue;
        }
      }
      return replacement;
    });

    if (invalid) {
      computedValue = invalidValue;
    }

    // https://drafts.csswg.org/css-cascade-5/#used
    let usedValue: StyleValue = computedValue;
    // https://drafts.csswg.org/css-color-4/#resolving-other-colors
    if (matchKeyword(computedValue, "currentcolor")) {
      const currentColor = getComputedStyleDecl({
        model,
        instanceSelector,
        state, // Keep the pseudo-element state for currentcolor resolution
        property: "color",
      });
      usedValue = currentColor.usedValue;
    }

    // fallback to initial value
    cascadedValue ??= initialValue;

    return { property, source, cascadedValue, computedValue, usedValue };
  }

  // Original behavior for non-pseudo-elements
  // start computing from the root
  for (let index = instanceSelector.length - 1; index >= 0; index -= 1) {
    const instanceId = instanceSelector[index];
    let usedCustomProperties = customPropertiesGraph.get(instanceId);
    if (usedCustomProperties === undefined) {
      usedCustomProperties = new Set();
      customPropertiesGraph.set(instanceId, usedCustomProperties);
    }

    // https://drafts.csswg.org/css-cascade-5/#inheriting
    const inheritedValue: StyleValue = computedValue;
    const inheritedSource: StyleValueSource =
      source.name === "local" ? { ...source, name: "remote" } : source;

    // https://drafts.csswg.org/css-cascade-5/#cascaded
    const cascaded = getCascadedValue({
      model,
      instanceId,
      ancestorIds: instanceSelector.slice(index + 1),
      styleSourceId,
      state: index === 0 ? state : undefined,
      property,
    });
    const inheritedCascadedValue = cascadedValue;
    cascadedValue = cascaded?.value;
    source = cascaded?.source ?? { name: "default" };

    // resolve specified value
    // https://drafts.csswg.org/css-cascade-5/#specified
    let specifiedValue: StyleValue = initialValue;

    // explicit defaulting
    // https://drafts.csswg.org/css-cascade-5/#defaulting-keywords
    if (matchKeyword(cascadedValue, "initial")) {
      specifiedValue = initialValue;
    } else if (
      matchKeyword(cascadedValue, "inherit") ||
      // treat currentcolor as inherit when used on color property
      // https://www.w3.org/TR/css-color-3/#currentColor-def
      (property === "color" && matchKeyword(cascadedValue, "currentcolor"))
    ) {
      specifiedValue = inheritedValue;
    } else if (matchKeyword(cascadedValue, "unset")) {
      if (inherited) {
        specifiedValue = inheritedValue;
      } else {
        specifiedValue = initialValue;
      }
    } else if (cascadedValue) {
      specifiedValue = cascadedValue;
    }
    // defaulting https://drafts.csswg.org/css-cascade-5/#defaulting
    else if (inherited) {
      specifiedValue = inheritedValue;
      cascadedValue = inheritedCascadedValue;
      source = inheritedSource;
    } else {
      specifiedValue = initialValue;
    }

    // https://drafts.csswg.org/css-cascade-5/#computed
    computedValue = specifiedValue;

    let invalid = false;
    // check whether the property was used with parent node
    // to support var(--var1), var(--var1) layers
    const parentUsedCustomProperties = usedCustomProperties;
    usedCustomProperties = new Set<CssProperty>(usedCustomProperties);
    customPropertiesGraph.set(instanceId, usedCustomProperties);
    computedValue = substituteVars(computedValue, (varValue) => {
      const customProperty = `--${varValue.value}` as const;
      // https://www.w3.org/TR/css-variables-1/#cycles
      if (parentUsedCustomProperties.has(customProperty)) {
        invalid = true;
        return varValue;
      }
      usedCustomProperties.add(customProperty);

      const fallback: undefined | VarFallback = varValue.fallback;
      const customPropertyValue = getComputedStyleDecl({
        model,
        // resolve custom properties on instance they are defined
        // instead of where they are accessed
        instanceSelector: instanceSelector.slice(index),
        property: customProperty,
        customPropertiesGraph,
      });
      let replacement = customPropertyValue.computedValue;
      // https://www.w3.org/TR/css-variables-1/#invalid-variables
      if (
        replacement.type === "guaranteedInvalid" ||
        (isCustomProperty === false && replacement.type === "invalid")
      ) {
        if (inherited) {
          replacement = fallback ?? inheritedValue;
        } else {
          replacement = fallback ?? initialValue;
        }
      }
      return replacement;
    });
    if (invalid) {
      computedValue = invalidValue;
      break;
    }
  }

  // https://drafts.csswg.org/css-cascade-5/#used
  let usedValue: StyleValue = computedValue;
  // https://drafts.csswg.org/css-color-4/#resolving-other-colors
  if (matchKeyword(computedValue, "currentcolor")) {
    const currentColor = getComputedStyleDecl({
      model,
      instanceSelector,
      property: "color",
    });
    usedValue = currentColor.usedValue;
  }

  // fallback to initial value
  cascadedValue ??= initialValue;

  return { property, source, cascadedValue, computedValue, usedValue };
};
