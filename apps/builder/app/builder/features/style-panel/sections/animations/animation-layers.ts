import {
  getAnimationLayerKeyframeName,
  parseAnimationNameValue,
  propertiesData,
  splitAnimationStyleValueLayers,
  validateKeyframesName,
} from "@webstudio-is/css-data";
import {
  isLayerValueItem,
  toValue,
  type CssProperty,
  type LayerValueItem,
  type StyleValue,
} from "@webstudio-is/css-engine";
import { toast } from "@webstudio-is/design-system";
import { getStyleDeclKey } from "@webstudio-is/sdk";
import { repeatUntil } from "~/shared/array-utils";
import {
  $selectedBreakpoint,
  $selectedInstancePathWithRoot,
  $selectedOrLastStyleSourceSelector,
} from "~/shared/nano-states";
import {
  getComputedStyleDecl,
  type ComputedStyleDecl,
} from "~/shared/style-object-model";
import { $availableKeyframeNames, $styleObjectModel } from "../../shared/model";
import {
  createBatchUpdate,
  publishStyleUpdates,
  type StyleUpdate,
  type StyleUpdateOptions,
} from "../../shared/use-style-data";

export const animationLongHandProperties = [
  "animation-name",
  "animation-duration",
  "animation-timing-function",
  "animation-delay",
  "animation-iteration-count",
  "animation-direction",
  "animation-fill-mode",
  "animation-play-state",
  "animation-composition",
] as const satisfies CssProperty[];

export type AnimationLonghandProperty =
  (typeof animationLongHandProperties)[number];

const getAnimationInitialLayer = (
  property: AnimationLonghandProperty
): LayerValueItem => {
  const initial = propertiesData[property].initial;
  if (isLayerValueItem(initial)) {
    return initial;
  }
  return { type: "unparsed", value: toValue(initial) };
};

export const getAnimationItemName = (
  item: LayerValueItem | undefined
): string => {
  if (item === undefined) {
    return "none";
  }
  const resolved = getAnimationLayerKeyframeName(item);
  if (resolved !== undefined && validateKeyframesName(resolved).success) {
    return resolved;
  }
  return toValue({ ...item, hidden: false });
};

export const getAnimationNameLayers = (
  animationNameDecl: ComputedStyleDecl<AnimationLonghandProperty>
): LayerValueItem[] =>
  splitAnimationStyleValueLayers(
    "animation-name",
    animationNameDecl.cascadedValue
  );

export const getAnimationEntryCount = (
  styles: ComputedStyleDecl<AnimationLonghandProperty>[]
): number => {
  const nameLayers = getAnimationNameLayers(styles[0]);
  if (nameLayers.length > 0) {
    return nameLayers.length;
  }
  let maxCount = 0;
  for (const styleDecl of styles) {
    if (styleDecl.source.name === "default") {
      continue;
    }
    const layers = splitAnimationStyleValueLayers(
      styleDecl.property,
      styleDecl.cascadedValue
    );
    maxCount = Math.max(maxCount, layers.length > 0 ? layers.length : 1);
  }
  return maxCount;
};

export const getAnimationEntryNameLayers = (
  styles: ComputedStyleDecl<AnimationLonghandProperty>[]
): LayerValueItem[] => {
  const nameLayers = getAnimationNameLayers(styles[0]);
  if (nameLayers.length > 0) {
    return nameLayers;
  }
  const entryCount = getAnimationEntryCount(styles);
  if (entryCount === 0) {
    return [];
  }
  return Array.from({ length: entryCount }, () =>
    getAnimationInitialLayer("animation-name")
  );
};

export const isAnimationEntryHidden = (
  styles: ComputedStyleDecl<AnimationLonghandProperty>[],
  index: number
): boolean => {
  const nameLayers = getAnimationNameLayers(styles[0]);
  if (nameLayers.length > 0) {
    return nameLayers[index]?.hidden === true;
  }
  for (const styleDecl of styles) {
    if (
      styleDecl.property === "animation-name" ||
      styleDecl.source.name === "default"
    ) {
      continue;
    }
    const layers = splitAnimationStyleValueLayers(
      styleDecl.property,
      styleDecl.cascadedValue
    );
    if (layers.length > 0) {
      return layers[index % layers.length]?.hidden === true;
    }
  }
  return false;
};

const alignAnimationLayers = (
  layers: LayerValueItem[],
  count: number
): LayerValueItem[] => repeatUntil(layers, count).slice(0, count);

export const getAlignedPropertyLayers = (
  property: AnimationLonghandProperty,
  value: StyleValue,
  count: number
): LayerValueItem[] => {
  const definedLayers = splitAnimationStyleValueLayers(property, value);
  const layers =
    definedLayers.length > 0
      ? definedLayers
      : [getAnimationInitialLayer(property)];
  return alignAnimationLayers(layers, count);
};

export const getAnimationPropertyLayers = (
  styles: ComputedStyleDecl<AnimationLonghandProperty>[],
  property: Exclude<AnimationLonghandProperty, "animation-name">,
  primaryCount?: number
): LayerValueItem[] => {
  const count = primaryCount ?? getAnimationEntryCount(styles);
  const styleDecl = styles.find((decl) => decl.property === property);
  if (styleDecl === undefined) {
    return alignAnimationLayers([getAnimationInitialLayer(property)], count);
  }
  return getAlignedPropertyLayers(property, styleDecl.cascadedValue, count);
};

export const withoutHiddenFlag = (item: LayerValueItem): LayerValueItem => {
  if (item.hidden === undefined) {
    return item;
  }
  const copy = { ...item };
  delete copy.hidden;
  return copy;
};

const syncLonghandHiddenFlags = (
  layers: LayerValueItem[],
  nameLayers: LayerValueItem[]
): LayerValueItem[] => {
  const allHidden =
    nameLayers.length > 0 && nameLayers.every((item) => item.hidden === true);
  return layers.map((item, itemIndex) => {
    const shouldHide =
      allHidden === false && nameLayers[itemIndex]?.hidden === true;
    if (shouldHide) {
      return { ...item, hidden: true };
    }
    return withoutHiddenFlag(item);
  });
};

export const setAnimationLayerItem = (
  styleDecl: ComputedStyleDecl<AnimationLonghandProperty>,
  index: number,
  newItem: StyleValue,
  options?: StyleUpdateOptions,
  nameLayers?: LayerValueItem[],
  entryCount?: number,
  hiddenEntries?: boolean[]
) => {
  const property = styleDecl.property;
  const unpacked =
    newItem.type === "layers"
      ? newItem.value[0]
      : splitAnimationStyleValueLayers(property, newItem)[0];
  if (unpacked === undefined) {
    return;
  }
  const targetLength =
    property !== "animation-name"
      ? Math.max(nameLayers?.length ?? 0, entryCount ?? 0, index + 1)
      : Math.max(
          splitAnimationStyleValueLayers(property, styleDecl.cascadedValue)
            .length,
          index + 1
        );
  const nextLayers = getAlignedPropertyLayers(
    property,
    styleDecl.cascadedValue,
    targetLength
  );
  const previousHidden = nextLayers[index]?.hidden === true;
  nextLayers[index] = unpacked;

  const hasExplicitNameLayers =
    nameLayers !== undefined && nameLayers.length > 0;
  const syncedLayers =
    property !== "animation-name" && hasExplicitNameLayers
      ? syncLonghandHiddenFlags(nextLayers, nameLayers)
      : nextLayers.map((item, itemIndex) => {
          const entryHidden =
            property !== "animation-name" &&
            hiddenEntries?.[itemIndex] === true;
          const isHidden =
            itemIndex === index
              ? previousHidden || entryHidden
              : item.hidden === true || entryHidden;
          return isHidden ? { ...item, hidden: true } : item;
        });

  const batch = createBatchUpdate();
  batch.setProperty(property)({
    type: "layers",
    value: syncedLayers,
  });
  batch.publish(options);
};

export type AnimationEntryAction =
  | { type: "add" }
  | { type: "delete"; index: number }
  | { type: "toggle"; index: number }
  | { type: "move"; oldIndex: number; newIndex: number };

const transformAnimationLayers = (
  layers: LayerValueItem[],
  property: AnimationLonghandProperty,
  action: AnimationEntryAction,
  isHiddenEntry: boolean
): LayerValueItem[] => {
  switch (action.type) {
    case "add":
      return [...layers, getAnimationInitialLayer(property)];
    case "delete":
      return layers.filter((_, itemIndex) => itemIndex !== action.index);
    case "toggle":
      return layers.map((item, itemIndex) =>
        itemIndex !== action.index
          ? item
          : isHiddenEntry
            ? withoutHiddenFlag(item)
            : { ...item, hidden: true }
      );
    case "move": {
      const next = [...layers];
      const [moved] = next.splice(action.oldIndex, 1);
      next.splice(action.newIndex, 0, moved);
      return next;
    }
  }
};

export const editAnimationEntries = (
  styles: ComputedStyleDecl<AnimationLonghandProperty>[],
  action: AnimationEntryAction
) => {
  if (action.type === "add" && styles[0].cascadedValue.type === "var") {
    toast.error("Cannot add styles to css variable");
    return;
  }

  const nameLayers = getAnimationNameLayers(styles[0]);
  const hasExplicitNameLayers = nameLayers.length > 0;
  const entryCount = getAnimationEntryCount(styles);
  if (action.type === "move" && entryCount < 2) {
    return;
  }

  const primaryCount =
    action.type === "delete" || action.type === "toggle"
      ? entryCount || action.index + 1
      : entryCount;
  const isHiddenEntry =
    action.type === "toggle"
      ? isAnimationEntryHidden(styles, action.index)
      : false;
  const nextNameLayers = hasExplicitNameLayers
    ? transformAnimationLayers(
        nameLayers,
        "animation-name",
        action,
        isHiddenEntry
      )
    : [];

  const updates: StyleUpdate[] = [];
  const pushLayerUpdate = (
    property: AnimationLonghandProperty,
    nextLayers: LayerValueItem[]
  ) => {
    if (nextLayers.length === 0) {
      updates.push({ operation: "delete", property });
      return;
    }
    const normalized =
      property !== "animation-name" && hasExplicitNameLayers
        ? syncLonghandHiddenFlags(nextLayers, nextNameLayers)
        : nextLayers;
    updates.push({
      operation: "set",
      property,
      value:
        action.type === "delete" &&
        normalized.length === 1 &&
        normalized[0].type === "var"
          ? normalized[0]
          : { type: "layers", value: normalized },
    });
  };

  for (const styleDecl of styles) {
    const property = styleDecl.property;
    const isName = property === "animation-name";
    if (isName && hasExplicitNameLayers) {
      pushLayerUpdate(property, nextNameLayers);
      continue;
    }
    if (isName && action.type === "add") {
      const hasPlaybackStyles = styles.some(
        (decl) =>
          decl.property !== "animation-name" && decl.source.name !== "default"
      );
      if (hasPlaybackStyles) {
        continue;
      }
    } else if (styleDecl.source.name === "default") {
      continue;
    }

    const layers = isName
      ? []
      : splitAnimationStyleValueLayers(property, styleDecl.cascadedValue);
    if (layers.length === 0) {
      if (action.type === "delete") {
        updates.push({ operation: "delete", property });
        continue;
      }
      if (
        (action.type === "add" && isName === false) ||
        (action.type === "move" && isName) ||
        (action.type === "toggle" && hasExplicitNameLayers)
      ) {
        continue;
      }
    }

    const aligned = alignAnimationLayers(
      layers.length > 0 ? layers : [getAnimationInitialLayer(property)],
      primaryCount
    );
    pushLayerUpdate(
      property,
      transformAnimationLayers(aligned, property, action, isHiddenEntry)
    );
  }

  publishStyleUpdates(updates);
};

export const resetAnimationsSection = (styles: ComputedStyleDecl[]) => {
  const updates: StyleUpdate[] = [];
  for (const styleDecl of styles) {
    if (
      styleDecl.source.name === "local" ||
      styleDecl.source.name === "overwritten"
    ) {
      updates.push({
        operation: "delete",
        property: styleDecl.property,
      });
    }
  }
  publishStyleUpdates(updates);
};

const resetAnimationNameLayerToInitial = (
  nameLayers: LayerValueItem[],
  index: number
): boolean => {
  const currentItem = nameLayers[index];
  if (
    currentItem === undefined ||
    (currentItem.type === "keyword" && currentItem.value === "none")
  ) {
    return false;
  }
  const initialName = getAnimationInitialLayer("animation-name");
  const nextLayers = [...nameLayers];
  nextLayers[index] =
    currentItem.hidden === true
      ? { ...initialName, hidden: true }
      : initialName;
  publishStyleUpdates([
    {
      operation: "set",
      property: "animation-name",
      value: {
        type: "layers",
        value: nextLayers,
      },
    },
  ]);
  return true;
};

export const resetAnimationEntryName = (
  animationNameDecl: ComputedStyleDecl<AnimationLonghandProperty>,
  index: number
) => {
  if (animationNameDecl.source.name === "default") {
    return;
  }
  const nameLayers = getAnimationNameLayers(animationNameDecl);
  if (nameLayers.length <= 1) {
    publishStyleUpdates([
      {
        operation: "delete",
        property: "animation-name",
      },
    ]);
    return;
  }
  resetAnimationNameLayerToInitial(nameLayers, index);
};

const getCurrentAnimationNameDecl = ():
  | ComputedStyleDecl<"animation-name">
  | undefined => {
  const instanceSelector =
    $selectedInstancePathWithRoot.get()?.[0]?.instanceSelector;
  const styleSourceSelector = $selectedOrLastStyleSourceSelector.get();
  if (instanceSelector === undefined || styleSourceSelector === undefined) {
    return undefined;
  }
  return getComputedStyleDecl({
    model: $styleObjectModel.get(),
    instanceSelector,
    styleSourceId: styleSourceSelector.styleSourceId,
    state: styleSourceSelector.state,
    property: "animation-name",
  });
};

const hasCascadedAnimationNameAfterDelete = (): boolean => {
  const instanceSelector =
    $selectedInstancePathWithRoot.get()?.[0]?.instanceSelector;
  const selectedBreakpoint = $selectedBreakpoint.get();
  const styleSourceSelector = $selectedOrLastStyleSourceSelector.get();
  if (
    instanceSelector === undefined ||
    selectedBreakpoint === undefined ||
    styleSourceSelector === undefined
  ) {
    return false;
  }
  const rawState = styleSourceSelector.state;
  const state =
    rawState !== undefined && rawState !== "" ? rawState : undefined;
  const targetKey = getStyleDeclKey({
    styleSourceId: styleSourceSelector.styleSourceId,
    breakpointId: selectedBreakpoint.id,
    state,
    property: "animationName",
  });
  const model = $styleObjectModel.get();
  let nextStyles = model.styles;
  if (model.styles.has(targetKey)) {
    nextStyles = new Map(model.styles);
    nextStyles.delete(targetKey);
  }
  let nextNestedTagStyles = model.nestedTagStyles;
  if (state?.startsWith(" ")) {
    const tag = model.instanceTags.get(instanceSelector[0]);
    const tagMap = tag ? model.nestedTagStyles.get(tag) : undefined;
    if (tag !== undefined && tagMap !== undefined) {
      const nextTagMap = new Map(tagMap);
      let removed = false;
      for (const [key, decl] of nextTagMap) {
        if (getStyleDeclKey(decl) === targetKey) {
          nextTagMap.delete(key);
          removed = true;
        }
      }
      if (removed) {
        nextNestedTagStyles = new Map(model.nestedTagStyles);
        nextNestedTagStyles.set(tag, nextTagMap);
      }
    }
  }
  const fallbackDecl = getComputedStyleDecl({
    model:
      nextStyles === model.styles &&
      nextNestedTagStyles === model.nestedTagStyles
        ? model
        : {
            ...model,
            styles: nextStyles,
            nestedTagStyles: nextNestedTagStyles,
          },
    instanceSelector,
    styleSourceId: styleSourceSelector.styleSourceId,
    state: styleSourceSelector.state,
    property: "animation-name",
  });
  return fallbackDecl.source.name !== "default";
};

const isCurrentAnimationEntryName = (
  index: number,
  expectedName: string
): boolean => {
  const updatedDecl = getCurrentAnimationNameDecl();
  if (updatedDecl === undefined) {
    return false;
  }
  return (
    getAnimationItemName(getAnimationNameLayers(updatedDecl)[index]) ===
    expectedName
  );
};

export const clearAnimationEntryName = (
  styles: ComputedStyleDecl<AnimationLonghandProperty>[],
  index: number
): boolean => {
  const animationNameDecl = styles[0];
  const nameLayers = getAnimationNameLayers(animationNameDecl);
  const entryCount = getAnimationEntryCount(styles);
  const hasPlaybackStyles = styles.some(
    (styleDecl) =>
      styleDecl.property !== "animation-name" &&
      styleDecl.source.name !== "default"
  );
  if (entryCount <= 1) {
    const isHidden = nameLayers[index]?.hidden === true;
    if (
      isHidden === false &&
      hasPlaybackStyles &&
      hasCascadedAnimationNameAfterDelete() === false
    ) {
      if (animationNameDecl.source.name !== "default") {
        publishStyleUpdates([
          {
            operation: "delete",
            property: "animation-name",
          },
        ]);
      }
      return isCurrentAnimationEntryName(index, "none");
    }
    const initialName = getAnimationInitialLayer("animation-name");
    publishStyleUpdates([
      {
        operation: "set",
        property: "animation-name",
        value: {
          type: "layers",
          value: [isHidden ? { ...initialName, hidden: true } : initialName],
        },
      },
    ]);
    return isCurrentAnimationEntryName(index, "none");
  }
  if (
    nameLayers.length === 0 ||
    resetAnimationNameLayerToInitial(nameLayers, index) === false
  ) {
    return true;
  }
  return isCurrentAnimationEntryName(index, "none");
};

export const selectAnimationEntryName = (
  styles: ComputedStyleDecl<AnimationLonghandProperty>[],
  index: number,
  name: string
): boolean => {
  const animationNameDecl = styles[0];
  const nameLayers = getAnimationNameLayers(animationNameDecl);
  const entryCount = getAnimationEntryCount(styles);
  const targetCount = Math.max(nameLayers.length, entryCount, index + 1);
  const currentItem = nameLayers[index];
  const currentName = getAnimationItemName(currentItem);
  const isHidden =
    nameLayers.length > 0
      ? currentItem?.hidden === true
      : isAnimationEntryHidden(styles, index);

  const trimmed = name.trim();
  const resolvedName = parseAnimationNameValue(trimmed) ?? trimmed;
  if (
    resolvedName === "" ||
    resolvedName === currentName ||
    validateKeyframesName(resolvedName).success === false ||
    $availableKeyframeNames.get().includes(resolvedName) === false
  ) {
    return false;
  }

  const initialName = getAnimationInitialLayer("animation-name");
  const nextLayers =
    nameLayers.length > 0
      ? Array.from(
          { length: targetCount },
          (_, itemIndex) => nameLayers[itemIndex] ?? initialName
        )
      : Array.from({ length: targetCount }, (_, itemIndex) =>
          isAnimationEntryHidden(styles, itemIndex)
            ? { ...initialName, hidden: true }
            : initialName
        );
  nextLayers[index] = {
    type: "unparsed",
    value: resolvedName,
    ...(isHidden ? { hidden: true } : {}),
  };

  const updates: StyleUpdate[] = [
    {
      operation: "set",
      property: "animation-name",
      value: {
        type: "layers",
        value: nextLayers,
      },
    },
  ];
  if (nameLayers.length === 0) {
    for (const styleDecl of styles) {
      const property = styleDecl.property;
      if (
        property === "animation-name" ||
        styleDecl.source.name === "default"
      ) {
        continue;
      }
      const aligned = getAlignedPropertyLayers(
        property,
        styleDecl.cascadedValue,
        targetCount
      );
      const synced = syncLonghandHiddenFlags(aligned, nextLayers);
      const changed = synced.some(
        (item, itemIndex) => item.hidden !== aligned[itemIndex]?.hidden
      );
      if (changed) {
        updates.push({
          operation: "set",
          property,
          value: {
            type: "layers",
            value: synced,
          },
        });
      }
    }
  }
  publishStyleUpdates(updates);
  return isCurrentAnimationEntryName(index, resolvedName);
};
