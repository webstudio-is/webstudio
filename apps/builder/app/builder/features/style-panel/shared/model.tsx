import { useMemo, useRef } from "react";
import { atom, computed, type ReadableAtom } from "nanostores";
import { useStore } from "@nanostores/react";
import {
  compareMedia,
  getKeyframesName,
  toKeyframesProperty,
  toValue,
  toVarFallback,
  type CssProperty,
  type KeyframesProperty,
  type KeyframesValue,
  type VarValue,
} from "@webstudio-is/css-engine";
import {
  doesBreakpointApplyTo,
  getRootKeyframeNames,
  isBaseWidthBreakpoint,
  isKeyframesDecl,
} from "@webstudio-is/project-build/runtime";
import {
  getRootLocalStyleSourceIds,
  ROOT_INSTANCE_ID,
  type Breakpoint,
} from "@webstudio-is/sdk";
import {
  $registeredComponentMetas,
  $selectedBreakpoint,
  $selectedBreakpointId,
  $selectedInstance,
  $selectedInstanceStates,
  $selectedInstanceStatesByInstanceId,
  $selectedInstanceStyleSources,
  $selectedOrLastStyleSourceSelector,
  $selectedStyleSources,
  $selectedStyleState,
  selectInstance,
} from "~/shared/nano-states";
import { $breakpoints } from "~/shared/sync/data-stores";
import {
  $styles,
  $styleSourceSelections,
  $styleSources,
} from "~/shared/sync/data-stores";
import {
  getComputedStyleDecl,
  type ComputedStyleDecl,
} from "~/shared/style-object-model";
import {
  createStyleObjectModel,
  getDefinedStyles,
} from "~/shared/style-model-stores";
import { $selectedInstancePathWithRoot } from "~/shared/nano-states";
import type { InstanceSelector } from "@webstudio-is/project-build/runtime";

const propertyNameCollator = new Intl.Collator();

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

export const { $instanceTags, $styleObjectModel } = createStyleObjectModel({
  $instancePath: $selectedInstancePathWithRoot,
  $matchingBreakpoints,
  $matchingStates: $selectedInstanceStates,
  $matchingStatesByInstanceId: $selectedInstanceStatesByInstanceId,
});

export const $selectedInstanceTag = computed(
  [$selectedInstance, $instanceTags],
  (selectedInstance, instanceTags) => {
    if (selectedInstance === undefined) {
      return;
    }
    return instanceTags.get(selectedInstance.id);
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
