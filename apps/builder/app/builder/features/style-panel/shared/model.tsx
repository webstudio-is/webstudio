import { useMemo, useRef } from "react";
import type { HtmlTags } from "@webstudio-is/html-data";
import { computed, type ReadableAtom } from "nanostores";
import { useStore } from "@nanostores/react";
import { propertiesData } from "@webstudio-is/css-data";
import {
  compareMedia,
  getKeyframesId,
  hyphenateProperty,
  isGlobalKeyframesValue,
  isKeyframesProperty,
  isStatelessKeyframesState,
  toValue,
  toVarFallback,
  type CssProperty,
  type KeyframesProperty,
  type KeyframesValue,
  type StyleValue,
  type VarValue,
} from "@webstudio-is/css-engine";
import { isBaseWidthBreakpoint } from "@webstudio-is/project-build/runtime";
import {
  getHtmlTagFromInstance,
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
  $selectedInstanceStates,
  $selectedInstanceStatesByInstanceId,
  $selectedOrLastStyleSourceSelector,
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
    matchingStatesByInstanceId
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

export const doesBreakpointApplyTo = (
  defBreakpointId: string,
  targetBreakpointId: string,
  breakpoints: ReadonlyMap<string, Breakpoint>
): boolean => {
  if (defBreakpointId === targetBreakpointId) {
    return true;
  }
  const defBp = breakpoints.get(defBreakpointId);
  if (defBp === undefined) {
    return false;
  }
  if (isBaseWidthBreakpoint(defBp)) {
    return true;
  }
  const targetBp = breakpoints.get(targetBreakpointId);
  if (targetBp === undefined) {
    return false;
  }
  if (defBp.condition !== undefined) {
    return (
      targetBp.condition !== undefined &&
      defBp.condition.trim() === targetBp.condition.trim()
    );
  }
  if (targetBp.condition !== undefined) {
    return false;
  }
  if (
    defBp.minWidth !== undefined &&
    (targetBp.minWidth === undefined || targetBp.minWidth < defBp.minWidth)
  ) {
    return false;
  }
  if (
    defBp.maxWidth !== undefined &&
    (targetBp.maxWidth === undefined || targetBp.maxWidth > defBp.maxWidth)
  ) {
    return false;
  }
  return true;
};

export type GlobalKeyframe = {
  id: string;
  name: string;
  property: KeyframesProperty;
  value: KeyframesValue & { name: string };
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
    styles
  ): GlobalKeyframe[] => {
    const rootStyleSourceOrder =
      styleSourceSelections.get(ROOT_INSTANCE_ID)?.values ?? [];
    if (rootStyleSourceOrder.length === 0) {
      return [];
    }
    const rootStyleSourceIndex = new Map(
      rootStyleSourceOrder.map((id, index) => [id, index])
    );
    const applicableBreakpoints =
      selectedBreakpoint === undefined
        ? matchingBreakpoints
        : matchingBreakpoints.filter((bpId) =>
            doesBreakpointApplyTo(bpId, selectedBreakpoint.id, breakpoints)
          );
    const applicableBreakpointIndex = new Map(
      applicableBreakpoints.map((bpId, index) => [bpId, index])
    );
    const selectedInstanceId = instancePath?.[0]?.instance.id;
    const rootStyleSourceId =
      selectedInstanceId === ROOT_INSTANCE_ID
        ? styleSourceSelector?.styleSourceId
        : undefined;
    const selectedRootSourceId =
      rootStyleSourceId ?? rootStyleSourceOrder.at(-1);
    const selectedBreakpointIndex = applicableBreakpoints.length - 1;
    type RootGlobalKeyframeCandidate = {
      property: KeyframesProperty;
      breakpointIndex: number;
      sourceIndex: number;
      styleSourceId: string;
      breakpointId: string;
      state: string | undefined;
    };
    const winningByName = new Map<string, RootGlobalKeyframeCandidate>();
    const selectedByName = new Map<string, RootGlobalKeyframeCandidate>();
    for (const styleDecl of styles.values()) {
      const sourceIndex = rootStyleSourceIndex.get(styleDecl.styleSourceId);
      const breakpointIndex = applicableBreakpointIndex.get(
        styleDecl.breakpointId
      );
      if (
        sourceIndex === undefined ||
        breakpointIndex === undefined ||
        !isKeyframesProperty(styleDecl.property) ||
        !isGlobalKeyframesValue(styleDecl.value) ||
        !isStatelessKeyframesState(styleDecl.state)
      ) {
        continue;
      }
      const name = styleDecl.value.name;
      const candidate: RootGlobalKeyframeCandidate = {
        property: styleDecl.property,
        breakpointIndex,
        sourceIndex,
        styleSourceId: styleDecl.styleSourceId,
        breakpointId: styleDecl.breakpointId,
        state: styleDecl.state,
      };
      const existing = winningByName.get(name);
      if (
        existing === undefined ||
        breakpointIndex > existing.breakpointIndex ||
        (breakpointIndex === existing.breakpointIndex &&
          sourceIndex >= existing.sourceIndex)
      ) {
        winningByName.set(name, candidate);
      }
      if (
        styleDecl.styleSourceId === selectedRootSourceId &&
        breakpointIndex === selectedBreakpointIndex
      ) {
        selectedByName.set(name, candidate);
      }
    }
    if (winningByName.size === 0) {
      return [];
    }
    const contextModel: StyleObjectModel =
      applicableBreakpoints.length === model.matchingBreakpoints.length
        ? model
        : { ...model, matchingBreakpoints: applicableBreakpoints };
    const sortedEntries = Array.from(winningByName.entries()).sort(
      ([nameA], [nameB]) => propertyNameCollator.compare(nameA, nameB)
    );
    const globalKeyframes: GlobalKeyframe[] = [];
    for (const [name, winning] of sortedEntries) {
      const selected = selectedByName.get(name);
      const property = selected?.property ?? winning.property;
      const computedDecl = getComputedStyleDecl({
        model: contextModel,
        instanceSelector: [ROOT_INSTANCE_ID],
        styleSourceId: rootStyleSourceId,
        state: undefined,
        property,
      });
      const isOverwrittenByDifferentId =
        selected !== undefined &&
        selected.property !== winning.property &&
        (winning.breakpointIndex > selected.breakpointIndex ||
          (winning.breakpointIndex === selected.breakpointIndex &&
            winning.sourceIndex > selected.sourceIndex));
      const declaration: ComputedStyleDecl = isOverwrittenByDifferentId
        ? {
            ...computedDecl,
            source: {
              name: "overwritten",
              instanceId: ROOT_INSTANCE_ID,
              styleSourceId: winning.styleSourceId,
              state: winning.state,
              breakpointId: winning.breakpointId,
            },
          }
        : computedDecl;
      if (isGlobalKeyframesValue(declaration.cascadedValue)) {
        globalKeyframes.push({
          id: getKeyframesId(property),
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

export const $availableKeyframeNames = computed(
  $globalKeyframes,
  (globalKeyframes): string[] =>
    globalKeyframes
      .filter((item) => item.value.hidden !== true)
      .map((item) => item.name)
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

export const createComputedStyleDeclStore = (
  property: CssProperty,
  options?: { stateless?: boolean }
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
        state: options?.stateless ? undefined : styleSourceSelector?.state,
        property,
      });
    }
  );
};

export const useStyleObjectModel = () => {
  return useStore($styleObjectModel);
};

export const useComputedStyleDecl = (
  property: CssProperty,
  options?: { stateless?: boolean }
) => {
  const stateless = options?.stateless === true;
  const $store = useMemo(
    () => createComputedStyleDeclStore(property, { stateless }),
    [property, stateless]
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

export const useParentComputedStyleDecl = (property: CssProperty) => {
  const $store = useMemo(
    () =>
      computed(
        [$styleObjectModel, $closestStylableInstanceSelector],
        (model, instanceSelector) => {
          return getComputedStyleDecl({
            model,
            instanceSelector,
            property,
          });
        }
      ),
    [property]
  );
  return useStore($store);
};

export const getInstanceStyleDecl = (
  property: CssProperty,
  instanceSelector: InstanceSelector
) => {
  return getComputedStyleDecl({
    model: $styleObjectModel.get(),
    instanceSelector,
    property,
  });
};

export const useComputedStyles = (properties: CssProperty[]) => {
  // cache each computed style store
  const cachedStores = useRef(
    new Map<CssProperty, ReadableAtom<ComputedStyleDecl>>()
  );
  const stores: ReadableAtom<ComputedStyleDecl>[] = [];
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
