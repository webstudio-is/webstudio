import { useMemo, useRef } from "react";
import type { HtmlTags } from "@webstudio-is/html-data";
import { atom, computed, type ReadableAtom } from "nanostores";
import { useStore } from "@nanostores/react";
import { propertiesData } from "@webstudio-is/css-data";
import {
  compareMedia,
  getKeyframesName,
  hyphenateProperty,
  isKeyframesProperty,
  toKeyframesProperty,
  toValue,
  toVarFallback,
  type CssProperty,
  type KeyframesProperty,
  type KeyframesValue,
  type StyleValue,
  type VarValue,
} from "@webstudio-is/css-engine";
import {
  doesBreakpointApplyTo,
  getRootKeyframeNames,
  isBaseWidthBreakpoint,
  isKeyframesDecl,
} from "@webstudio-is/project-build/runtime";
import {
  canonicalizeModeIds,
  deriveModeAttributeName,
  getHtmlTagFromInstance,
  getRootLocalStyleSourceIds,
  ROOT_INSTANCE_ID,
  type Styles,
  type StyleSourceSelections,
  type Breakpoint,
  type Instance,
  type WsComponentMeta,
} from "@webstudio-is/sdk";
import { rootComponent } from "@webstudio-is/sdk";
import {
  $registeredComponentMetas,
  $propsIndex,
  $selectedBreakpoint,
  $selectedBreakpointId,
  $selectedInstance,
  $selectedInstanceStates,
  $selectedInstanceStatesByInstanceId,
  $selectedInstanceStyleSources,
  $selectedOrLastStyleSourceSelector,
  $selectedStyleSources,
  $selectedStyleState,
  $styleManagerModes,
  $validSelectedModeIds,
  selectInstance,
} from "~/shared/nano-states";
import { $breakpoints } from "~/shared/sync/data-stores";
import {
  $props,
  $styles,
  $styleSourceSelections,
  $styleSources,
} from "~/shared/sync/data-stores";
import {
  getComputedStyleDecl,
  getPresetStyleDeclKey,
  indexNestedTagStyles,
  indexStyleSourceSelectionOrder,
  type ComputedStyleDecl,
  type StyleObjectModel,
} from "~/shared/style-object-model";
import { $selectedInstancePathWithRoot } from "~/shared/nano-states";
import type { InstancePath } from "@webstudio-is/project-build/runtime";
import type { InstanceSelector } from "@webstudio-is/project-build/runtime";

const propertyNameCollator = new Intl.Collator();

const $presetStyles = computed($registeredComponentMetas, (metas) => {
  const presetStyles = new Map<string, StyleValue>();
  for (const [component, meta] of metas) {
    for (const [tag, styles] of Object.entries(meta.presetStyle ?? {})) {
      for (const styleDecl of styles) {
        const key = getPresetStyleDeclKey({
          component,
          tag,
          state: styleDecl.state,
          property: styleDecl.property,
        });
        presetStyles.set(key, styleDecl.value);
      }
    }
  }
  return presetStyles;
});

const $indexedStyles = computed($styles, (styles) => ({
  styles,
  nestedTagStyles: indexNestedTagStyles(styles),
}));

const $indexedSelections = computed($styleSourceSelections, (selections) => ({
  selections,
  order: indexStyleSourceSelectionOrder(selections),
}));

const $tagStyleIds = computed($styleSources, (styleSources) => {
  const ids = new Map<string, string>();
  for (const source of styleSources.values()) {
    if (source.type === "tag") {
      ids.set(source.tag, source.id);
    }
  }
  return ids;
});

export const $instanceTags = computed(
  [
    $registeredComponentMetas,
    $propsIndex,
    $props,
    $selectedInstancePathWithRoot,
  ],
  (metas, propsIndex, props, instancePath) => {
    const instanceTags = new Map<Instance["id"], HtmlTags>();
    if (instancePath === undefined) {
      return instanceTags;
    }
    for (const { instance } of instancePath) {
      const tag = getHtmlTagFromInstance({
        instance,
        metas,
        props,
        htmlTagsByInstanceId: propsIndex.htmlTagsByInstanceId,
      });
      if (tag !== undefined) {
        instanceTags.set(instance.id, tag as HtmlTags);
      }
    }
    return instanceTags;
  }
);

export const $selectedInstanceTag = computed(
  [$selectedInstance, $instanceTags],
  (selectedInstance, instanceTags) => {
    if (selectedInstance === undefined) {
      return;
    }
    return instanceTags.get(selectedInstance.id);
  }
);

const $instanceComponents = computed(
  $selectedInstancePathWithRoot,
  (instancePath) => {
    const instanceComponents = new Map<Instance["id"], Instance["component"]>([
      [ROOT_INSTANCE_ID, rootComponent],
    ]);
    if (instancePath === undefined) {
      return instanceComponents;
    }
    // store only component for selected instance and ancestors
    // to avoid iterating over all instances in the project
    for (const { instance } of instancePath) {
      instanceComponents.set(instance.id, instance.component);
    }
    return instanceComponents;
  }
);

export const $matchingBreakpoints = computed(
  [$breakpoints, $selectedBreakpoint],
  (breakpoints, selectedBreakpoint) => {
    const sortedBreakpoints = Array.from(breakpoints.values()).sort(
      compareMedia
    );
    const matchingBreakpoints: Breakpoint["id"][] = [];
    for (const breakpoint of sortedBreakpoints) {
      matchingBreakpoints.push(breakpoint.id);
      if (breakpoint.id === selectedBreakpoint?.id) {
        break;
      }
    }
    return matchingBreakpoints;
  }
);

const getDefinedStyles = ({
  instancePath,
  metas,
  matchingBreakpoints: matchingBreakpointsArray,
  styleSourceSelections,
  styles,
  tagStyleIds,
  instanceTags,
}: {
  instancePath: InstancePath;
  metas: Map<string, WsComponentMeta>;
  matchingBreakpoints: Breakpoint["id"][];
  styleSourceSelections: StyleSourceSelections;
  styles: Styles;
  tagStyleIds: Map<string, string>;
  instanceTags: Map<Instance["id"], HtmlTags>;
}) => {
  type Defined = {
    property: CssProperty;
    listed?: boolean;
  };

  const inheritedStyleSources = new Set();
  const instanceStyleSources = new Set();
  const matchingBreakpoints = new Set(matchingBreakpointsArray);
  const startingInstanceSelector = instancePath[0].instanceSelector;

  const instanceStyles = new Set<Defined>();
  const inheritedStyles = new Set<Defined>();
  const presetStyles = new Set<Defined>();

  for (const { instance } of instancePath) {
    const meta = metas.get(instance.component);
    for (const preset of Object.values(meta?.presetStyle ?? {})) {
      for (const styleDecl of preset) {
        presetStyles.add({ property: styleDecl.property });
      }
    }
    const styleSources = styleSourceSelections.get(instance.id)?.values;
    if (styleSources) {
      for (const styleSourceId of styleSources) {
        if (instance.id === startingInstanceSelector[0]) {
          instanceStyleSources.add(styleSourceId);
        } else {
          inheritedStyleSources.add(styleSourceId);
        }
      }
    }
    const tag = instanceTags.get(instance.id);
    const tagStyleId = tag ? tagStyleIds.get(tag) : undefined;
    if (tagStyleId) {
      if (instance.id === startingInstanceSelector[0]) {
        instanceStyleSources.add(tagStyleId);
      } else {
        inheritedStyleSources.add(tagStyleId);
      }
    }
  }
  for (const styleDecl of styles.values()) {
    if (
      isKeyframesProperty(styleDecl.property) ||
      styleDecl.value.type === "keyframes"
    ) {
      continue;
    }
    const property = hyphenateProperty(styleDecl.property);
    if (
      matchingBreakpoints.has(styleDecl.breakpointId) &&
      instanceStyleSources.has(styleDecl.styleSourceId)
    ) {
      instanceStyles.add({
        property,
        listed: styleDecl.listed,
      });
    }
    // custom properties are always inherited
    const inherited = propertiesData[property]?.inherited ?? true;
    if (
      matchingBreakpoints.has(styleDecl.breakpointId) &&
      inheritedStyleSources.has(styleDecl.styleSourceId) &&
      inherited
    ) {
      inheritedStyles.add({
        property,
        listed: styleDecl.listed,
      });
    }
  }

  // We are sorting by alphabet within each group.
  const sortByProperty = (a: { property: string }, b: { property: string }) => {
    return propertyNameCollator.compare(a.property, b.property);
  };

  return [
    ...Array.from(instanceStyles).sort(sortByProperty),
    ...Array.from(inheritedStyles).sort(sortByProperty),
    ...Array.from(presetStyles).sort(sortByProperty),
  ];
};

const $activeModeIdsByInstanceId = computed(
  [
    $selectedInstancePathWithRoot,
    $props,
    $styleManagerModes,
    $validSelectedModeIds,
  ],
  (instancePath, props, modes, selectedModeIds) => {
    const map = new Map<Instance["id"], readonly string[]>();
    if (modes.length === 0 || instancePath === undefined) {
      return map;
    }
    const modeByAttrAndValue = new Map<string, string>();
    const attrByModeId = new Map<string, string>();
    for (const mode of modes) {
      const attr = deriveModeAttributeName(mode.name);
      if (attr !== undefined) {
        modeByAttrAndValue.set(`${attr}=${mode.value}`, mode.id);
        attrByModeId.set(mode.id, attr);
      }
    }
    const propsByInstanceId = new Map<string, Map<string, string>>();
    for (const prop of props.values()) {
      if (prop.type === "string" && prop.name.startsWith("data-")) {
        let mapForInstance = propsByInstanceId.get(prop.instanceId);
        if (mapForInstance === undefined) {
          mapForInstance = new Map();
          propsByInstanceId.set(prop.instanceId, mapForInstance);
        }
        mapForInstance.set(prop.name, prop.value);
      }
    }
    // Walk root-to-leaf so nearer section mode attributes override outer ones.
    const activeByAttr = new Map<string, string>();
    for (const modeId of selectedModeIds) {
      const attr = attrByModeId.get(modeId);
      if (attr !== undefined) {
        activeByAttr.set(attr, modeId);
      }
    }
    for (let index = instancePath.length - 1; index >= 0; index -= 1) {
      const instanceId = instancePath[index].instance.id;
      const instanceAttrs = propsByInstanceId.get(instanceId);
      if (instanceAttrs !== undefined) {
        for (const [attr, value] of instanceAttrs) {
          const matchedModeId = modeByAttrAndValue.get(`${attr}=${value}`);
          if (matchedModeId !== undefined) {
            activeByAttr.set(attr, matchedModeId);
          }
        }
      }
      map.set(
        instanceId,
        canonicalizeModeIds(Array.from(activeByAttr.values()))
      );
    }
    return map;
  }
);

export const $styleObjectModel = computed(
  [
    $indexedStyles,
    $tagStyleIds,
    $indexedSelections,
    $presetStyles,
    $instanceTags,
    $instanceComponents,
    $matchingBreakpoints,
    $selectedInstanceStates,
    $selectedInstanceStatesByInstanceId,
    $styleManagerModes,
    $validSelectedModeIds,
    $activeModeIdsByInstanceId,
  ],
  (
    { styles, nestedTagStyles },
    tagStyleIds,
    { selections: styleSourceSelections, order: styleSourceSelectionOrder },
    presetStyles,
    instanceTags,
    instanceComponents,
    matchingBreakpoints,
    matchingStates,
    matchingStatesByInstanceId,
    modes,
    selectedModeIds,
    activeModeIdsByInstanceId
  ): StyleObjectModel => {
    return {
      styles,
      nestedTagStyles,
      tagStyleIds,
      styleSourceSelections,
      styleSourceSelectionOrder,
      presetStyles,
      instanceTags,
      instanceComponents,
      matchingBreakpoints,
      matchingStates,
      matchingStatesByInstanceId,
      modes,
      selectedModeIds,
      activeModeIdsByInstanceId,
    };
  }
);

export const $computedStyleDeclarations = computed(
  [
    $styleObjectModel,
    $selectedInstancePathWithRoot,
    $selectedOrLastStyleSourceSelector,
    $registeredComponentMetas,
    $matchingBreakpoints,
    $styleSourceSelections,
    $styles,
  ],
  (
    model,
    instancePath,
    styleSourceSelector,
    metas,
    matchingBreakpoints,
    styleSourceSelections,
    styles
  ) => {
    if (instancePath === undefined) {
      return [];
    }
    const definedStyles = getDefinedStyles({
      instancePath,
      metas,
      matchingBreakpoints,
      styleSourceSelections,
      styles,
      tagStyleIds: model.tagStyleIds,
      instanceTags: model.instanceTags,
    });
    // In advanced mode we assume user knows the properties they need, so we don't need to show these.
    // @todo will be fully deleted https://github.com/webstudio-is/webstudio/issues/4871
    definedStyles.push(
      { property: "cursor" },
      { property: "mix-blend-mode" },
      { property: "opacity" },
      { property: "pointer-events" },
      { property: "user-select" }
    );
    const computedStyles = new Map<string, ComputedStyleDecl>();
    for (const { property, listed } of definedStyles) {
      // deduplicate by property name
      if (computedStyles.has(property)) {
        continue;
      }
      const computedStyleDecl = getComputedStyleDecl({
        model,
        instanceSelector: instancePath?.[0].instanceSelector,
        styleSourceId: styleSourceSelector?.styleSourceId,
        state: styleSourceSelector?.state,
        property,
      });
      // @todo We will delete it once we have added additional filters to advanced panel and
      // don't need to differentiate this any more.
      computedStyleDecl.listed = listed;

      computedStyles.set(property, computedStyleDecl);
    }
    return Array.from(computedStyles.values());
  }
);

export const defaultKeyframesValue: KeyframesValue = {
  type: "keyframes",
  value: [
    { offset: 0, styles: {} },
    { offset: 1, styles: {} },
  ],
};

export type GlobalKeyframe = {
  name: string;
  property: KeyframesProperty;
  value: KeyframesValue;
  declaration: ComputedStyleDecl;
};

export const $globalKeyframes = computed(
  [
    $styleObjectModel,
    $selectedInstancePathWithRoot,
    $selectedOrLastStyleSourceSelector,
    $matchingBreakpoints,
    $breakpoints,
    $selectedBreakpoint,
    $styleSourceSelections,
    $styleSources,
    $styles,
  ],
  (
    model,
    instancePath,
    styleSourceSelector,
    matchingBreakpoints,
    breakpoints,
    selectedBreakpoint,
    styleSourceSelections,
    styleSources,
    styles
  ): GlobalKeyframe[] => {
    const allRootStyleSourceOrder =
      styleSourceSelections.get(ROOT_INSTANCE_ID)?.values ?? [];
    const rootLocalStyleSourceOrder = getRootLocalStyleSourceIds({
      styleSources,
      styleSourceSelections,
    });
    if (rootLocalStyleSourceOrder.length === 0) {
      return [];
    }
    const rootLocalStyleSourceSet = new Set(rootLocalStyleSourceOrder);
    const applicableBreakpoints =
      selectedBreakpoint === undefined
        ? matchingBreakpoints
        : matchingBreakpoints.filter((bpId) =>
            doesBreakpointApplyTo(bpId, selectedBreakpoint.id, breakpoints)
          );
    const applicableBreakpointSet = new Set(applicableBreakpoints);
    const selectedInstanceId = instancePath?.[0]?.instance.id;
    const rootStyleSourceId =
      selectedInstanceId === ROOT_INSTANCE_ID
        ? styleSourceSelector?.styleSourceId
        : undefined;
    const propertiesByName = new Map<string, KeyframesProperty>();
    for (const styleDecl of styles.values()) {
      if (
        !rootLocalStyleSourceSet.has(styleDecl.styleSourceId) ||
        !applicableBreakpointSet.has(styleDecl.breakpointId) ||
        !isKeyframesDecl(styleDecl)
      ) {
        continue;
      }
      const name = getKeyframesName(styleDecl.property);
      if (!propertiesByName.has(name)) {
        propertiesByName.set(name, styleDecl.property);
      }
    }
    if (propertiesByName.size === 0) {
      return [];
    }
    let contextModel = model;
    if (applicableBreakpoints.length !== model.matchingBreakpoints.length) {
      contextModel = {
        ...contextModel,
        matchingBreakpoints: applicableBreakpoints,
      };
    }
    if (rootLocalStyleSourceOrder.length !== allRootStyleSourceOrder.length) {
      const nextSelections = new Map(contextModel.styleSourceSelections);
      nextSelections.set(ROOT_INSTANCE_ID, {
        instanceId: ROOT_INSTANCE_ID,
        values: rootLocalStyleSourceOrder,
      });
      contextModel = {
        ...contextModel,
        styleSourceSelections: nextSelections,
      };
    }
    const sortedEntries = Array.from(propertiesByName.entries()).sort(
      ([nameA], [nameB]) => propertyNameCollator.compare(nameA, nameB)
    );
    const globalKeyframes: GlobalKeyframe[] = [];
    for (const [name, property] of sortedEntries) {
      const declaration = getComputedStyleDecl({
        model: contextModel,
        instanceSelector: [ROOT_INSTANCE_ID],
        styleSourceId: rootStyleSourceId,
        state: undefined,
        property,
      });
      if (declaration.cascadedValue.type === "keyframes") {
        globalKeyframes.push({
          name,
          property,
          value: declaration.cascadedValue,
          declaration,
        });
      }
    }
    return globalKeyframes;
  }
);

export type KeyframesFocusRequest = {
  name?: string;
};

export const $keyframesFocusRequest = atom<KeyframesFocusRequest | undefined>(
  undefined
);

export const jumpToGlobalRootKeyframes = (keyframeName?: string) => {
  const breakpoints = $breakpoints.get();
  const rootLocalStyleSourceOrder = getRootLocalStyleSourceIds({
    styleSources: $styleSources.get(),
    styleSourceSelections: $styleSourceSelections.get(),
  });
  const rootLocalStyleSourceRank = new Map(
    rootLocalStyleSourceOrder.map((id, index) => [id, index] as const)
  );
  const keyframeProperty =
    keyframeName === undefined ? undefined : toKeyframesProperty(keyframeName);
  // Sort descending by Global Root local style source order so cascade-winning
  // (later) definitions are chosen first for any matching breakpoint.
  const matchingDefinitions =
    keyframeProperty === undefined
      ? []
      : Array.from($styles.get().values())
          .filter(
            (styleDecl) =>
              isKeyframesDecl(styleDecl) &&
              styleDecl.property === keyframeProperty &&
              styleDecl.value.hidden !== true &&
              rootLocalStyleSourceRank.has(styleDecl.styleSourceId) &&
              breakpoints.has(styleDecl.breakpointId)
          )
          .sort(
            (left, right) =>
              (rootLocalStyleSourceRank.get(right.styleSourceId) ?? -1) -
              (rootLocalStyleSourceRank.get(left.styleSourceId) ?? -1)
          );
  let matchingDefinition = matchingDefinitions[0];
  if (matchingDefinitions.length > 1) {
    const selectedBreakpointId = $selectedBreakpointId.get();
    const matchingBreakpoints = $matchingBreakpoints.get();
    const exactMatch =
      selectedBreakpointId === undefined
        ? undefined
        : matchingDefinitions.find(
            (styleDecl) => styleDecl.breakpointId === selectedBreakpointId
          );
    if (exactMatch !== undefined) {
      matchingDefinition = exactMatch;
    } else {
      let cascadedMatch: (typeof matchingDefinitions)[number] | undefined;
      if (selectedBreakpointId !== undefined) {
        for (let i = matchingBreakpoints.length - 1; i >= 0; i -= 1) {
          const bpId = matchingBreakpoints[i];
          if (doesBreakpointApplyTo(bpId, selectedBreakpointId, breakpoints)) {
            const candidate = matchingDefinitions.find(
              (styleDecl) => styleDecl.breakpointId === bpId
            );
            if (candidate !== undefined) {
              cascadedMatch = candidate;
              break;
            }
          }
        }
      }
      matchingDefinition =
        cascadedMatch ??
        matchingDefinitions.find((styleDecl) => {
          const bp = breakpoints.get(styleDecl.breakpointId);
          return bp !== undefined && isBaseWidthBreakpoint(bp);
        }) ??
        matchingDefinitions[0];
    }
  }
  selectInstance([ROOT_INSTANCE_ID]);
  const rootLocalStyleSource = $selectedInstanceStyleSources
    .get()
    .find(
      (styleSource) =>
        styleSource.type === "local" &&
        (matchingDefinition === undefined ||
          styleSource.id === matchingDefinition.styleSourceId)
    );
  const nextSelectedStyleSources = new Map($selectedStyleSources.get());
  if (rootLocalStyleSource !== undefined) {
    nextSelectedStyleSources.set(ROOT_INSTANCE_ID, rootLocalStyleSource.id);
  } else {
    nextSelectedStyleSources.delete(ROOT_INSTANCE_ID);
  }
  $selectedStyleSources.set(nextSelectedStyleSources);
  $selectedStyleState.set(undefined);
  if (matchingDefinition?.breakpointId !== undefined) {
    $selectedBreakpointId.set(matchingDefinition.breakpointId);
  }
  $keyframesFocusRequest.set({
    name: matchingDefinition === undefined ? undefined : keyframeName,
  });
};

export const $availableKeyframeNames = computed(
  [$breakpoints, $styleSourceSelections, $styleSources, $styles],
  (breakpoints, styleSourceSelections, styleSources, styles): string[] => {
    const rootLocalStyleSourceIds = new Set(
      getRootLocalStyleSourceIds({ styleSources, styleSourceSelections })
    );
    return Array.from(
      getRootKeyframeNames(styles, rootLocalStyleSourceIds, breakpoints, {
        includeHidden: false,
      })
    ).sort(propertyNameCollator.compare);
  }
);

export const $availableVariables = computed(
  $computedStyleDeclarations,
  (computedStyles) => {
    const availableVariables: VarValue[] = [];
    for (const styleDecl of computedStyles) {
      if (styleDecl.property.startsWith("--")) {
        availableVariables.push({
          type: "var",
          value: styleDecl.property.slice(2),
          fallback: toVarFallback(styleDecl.computedValue),
        });
      }
    }
    return availableVariables;
  }
);

/**
 * Resolved CSS custom properties for the currently selected element,
 * keyed by full property name (e.g. "--clr-red" → "#f00").
 * Used to substitute var() references when parsing shorthand CSS input.
 */
export const $cssVarsMap = computed(
  $computedStyleDeclarations,
  (computedStyles): Map<string, string> => {
    const map = new Map<string, string>();
    for (const styleDecl of computedStyles) {
      if (styleDecl.property.startsWith("--")) {
        map.set(styleDecl.property, toValue(styleDecl.computedValue));
      }
    }
    return map;
  }
);

export const $availableUnitVariables = computed(
  $availableVariables,
  (availableVariables) =>
    availableVariables.filter(
      (value) =>
        value.fallback?.type === "unit" ||
        value.fallback?.type === "keyword" ||
        value.fallback?.type === "unparsed"
    )
);

export const $availableColorVariables = computed(
  $availableVariables,
  (availableVariables) =>
    availableVariables.filter(
      (value) =>
        value.fallback?.type === "rgb" ||
        value.fallback?.type === "color" ||
        value.fallback?.type === "keyword" ||
        value.fallback?.type === "unparsed"
    )
);

export const createComputedStyleDeclStore = <Property extends CssProperty>(
  property: Property
) => {
  return computed(
    [
      $styleObjectModel,
      $selectedInstancePathWithRoot,
      $selectedOrLastStyleSourceSelector,
    ],
    (model, instancePath, styleSourceSelector) => {
      return getComputedStyleDecl({
        model,
        instanceSelector: instancePath?.[0].instanceSelector,
        styleSourceId: styleSourceSelector?.styleSourceId,
        state: styleSourceSelector?.state,
        property,
      });
    }
  );
};

export const useStyleObjectModel = () => {
  return useStore($styleObjectModel);
};

export const useComputedStyleDecl = <Property extends CssProperty>(
  property: Property
) => {
  const $store = useMemo(
    () => createComputedStyleDeclStore(property),
    [property]
  );
  return useStore($store);
};

const $closestStylableInstanceSelector = computed(
  [$selectedInstancePathWithRoot, $registeredComponentMetas],
  (instancePath, metas) => {
    // ignore unstylable instances which do not affect parent/child relationships
    if (instancePath === undefined) {
      return;
    }
    const match = instancePath.find(({ instance }, index) => {
      // start with parent
      if (index === 0) {
        return false;
      }
      return metas.get(instance.component)?.presetStyle !== undefined;
    });
    return match?.instanceSelector;
  }
);

const parentComputedValueStores = new Map<CssProperty, ReadableAtom<string>>();

export const useParentComputedValue = (property: CssProperty) => {
  let $store = parentComputedValueStores.get(property);
  if ($store === undefined) {
    $store = computed(
      [$styleObjectModel, $closestStylableInstanceSelector],
      (model, instanceSelector) =>
        toValue(
          getComputedStyleDecl({
            model,
            instanceSelector,
            property,
          }).computedValue
        )
    );
    parentComputedValueStores.set(property, $store);
  }
  return useStore($store);
};

export const getInstanceStyleDecl = <Property extends CssProperty>(
  property: Property,
  instanceSelector: InstanceSelector
) => {
  return getComputedStyleDecl({
    model: $styleObjectModel.get(),
    instanceSelector,
    property,
  });
};

export const useComputedStyles = <Property extends CssProperty>(
  properties: readonly Property[]
) => {
  // cache each computed style store
  const cachedStores = useRef(
    new Map<Property, ReadableAtom<ComputedStyleDecl<Property>>>()
  );
  const stores: ReadableAtom<ComputedStyleDecl<Property>>[] = [];
  for (const property of properties) {
    let store = cachedStores.current.get(property);
    if (store === undefined) {
      store = createComputedStyleDeclStore(property);
      cachedStores.current.set(property, store);
    }
    stores.push(store);
  }
  // combine all styles into single list
  const $styles = useMemo(() => {
    return computed(stores, (...computedStyles) => computedStyles);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [properties.join()]);
  return useStore($styles);
};
