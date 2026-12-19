import {
  getAnimationLayerKeyframeName,
  parseAnimationNameValue,
  propertiesData,
  splitAnimationStyleValueLayers,
  validateKeyframesName,
} from "@webstudio-is/css-data";
import {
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
  animationNameDecl: ComputedStyleDecl
): LayerValueItem[] =>
  splitAnimationStyleValueLayers(
    "animation-name",
    animationNameDecl.cascadedValue
  );

export const getAnimationEntryCount = (styles: ComputedStyleDecl[]): number => {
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
      styleDecl.property as AnimationLonghandProperty,
      styleDecl.cascadedValue
    );
    maxCount = Math.max(maxCount, layers.length > 0 ? layers.length : 1);
  }
  return maxCount;
};

export const getAnimationEntryNameLayers = (
  styles: ComputedStyleDecl[]
): LayerValueItem[] => {
  const entryCount = getAnimationEntryCount(styles);
  if (entryCount === 0) {
    return [];
  }
  const nameLayers = getAnimationNameLayers(styles[0]);
  if (nameLayers.length >= entryCount) {
    return nameLayers;
  }
  return Array.from(
    { length: entryCount },
    (_, index) =>
      nameLayers[index] ??
      (propertiesData["animation-name"].initial as LayerValueItem)
  );
};

export const isAnimationEntryHidden = (
  styles: ComputedStyleDecl[],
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
      styleDecl.property as AnimationLonghandProperty,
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
      : [propertiesData[property].initial as LayerValueItem];
  return alignAnimationLayers(layers, count);
};

export const getAnimationPropertyLayers = (
  styles: ComputedStyleDecl[],
  property: AnimationLonghandProperty,
  primaryCount?: number
): LayerValueItem[] => {
  if (property === "animation-name") {
    return getAnimationEntryNameLayers(styles);
  }
  const count = primaryCount ?? getAnimationEntryCount(styles);
  const styleDecl = styles.find((decl) => decl.property === property);
  if (styleDecl === undefined) {
    return alignAnimationLayers(
      [propertiesData[property].initial as LayerValueItem],
      count
    );
  }
  return getAlignedPropertyLayers(property, styleDecl.cascadedValue, count);
};

export const withoutHiddenFlag = (item: LayerValueItem): LayerValueItem => {
  if (item.hidden === undefined) {
    return item;
  }
  const { hidden: _hidden, ...visible } = item;
  return visible as LayerValueItem;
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
  styleDecl: ComputedStyleDecl,
  index: number,
  newItem: StyleValue,
  options?: StyleUpdateOptions,
  nameLayers?: LayerValueItem[],
  entryCount?: number,
  hiddenEntries?: boolean[]
) => {
  const property = styleDecl.property as AnimationLonghandProperty;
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

export const addAnimationEntry = (
  styles: ComputedStyleDecl[]
): { nextIndex: number } | undefined => {
  if (styles[0].cascadedValue.type === "var") {
    toast.error("Cannot add styles to css variable");
    return;
  }
  const existingNameLayers = getAnimationNameLayers(styles[0]);
  const existingCount = getAnimationEntryCount(styles);
  const hasExplicitNameLayers = existingNameLayers.length > 0;
  const hasPlaybackStyles = styles.some(
    (styleDecl) =>
      styleDecl.property !== "animation-name" &&
      styleDecl.source.name !== "default"
  );
  const initialName = propertiesData["animation-name"]
    .initial as LayerValueItem;
  const nextNameLayers: LayerValueItem[] = [
    ...(hasExplicitNameLayers
      ? existingNameLayers
      : Array.from({ length: existingCount }, () => initialName)),
    initialName,
  ];
  const updates: StyleUpdate[] = [];
  if (hasExplicitNameLayers || existingCount === 0 || !hasPlaybackStyles) {
    updates.push({
      operation: "set",
      property: "animation-name",
      value: {
        type: "layers",
        value: nextNameLayers,
      },
    });
  }

  // Align non-default playback longhands with the new entry so previous
  // entries' values (or hidden flags) do not repeat onto the new animation.
  if (existingCount > 0) {
    for (const styleDecl of styles) {
      const property = styleDecl.property as AnimationLonghandProperty;
      if (
        property === "animation-name" ||
        styleDecl.source.name === "default"
      ) {
        continue;
      }
      const existingLayers = splitAnimationStyleValueLayers(
        property,
        styleDecl.cascadedValue
      );
      if (existingLayers.length === 0) {
        continue;
      }
      const aligned = alignAnimationLayers(existingLayers, existingCount);
      aligned.push(propertiesData[property].initial as LayerValueItem);
      updates.push({
        operation: "set",
        property,
        value: {
          type: "layers",
          value: hasExplicitNameLayers
            ? syncLonghandHiddenFlags(aligned, nextNameLayers)
            : aligned,
        },
      });
    }
  }

  publishStyleUpdates(updates);
  return { nextIndex: existingCount };
};

export const deleteAnimationEntry = (
  styles: ComputedStyleDecl[],
  index: number
) => {
  const nameLayers = getAnimationNameLayers(styles[0]);
  const hasExplicitNameLayers = nameLayers.length > 0;
  const primaryCount = getAnimationEntryCount(styles) || index + 1;
  const remainingNameLayers = nameLayers.filter(
    (_, itemIndex) => itemIndex !== index
  );

  const updates: StyleUpdate[] = [];
  for (const styleDecl of styles) {
    const property = styleDecl.property as AnimationLonghandProperty;
    if (styleDecl.source.name === "default") {
      continue;
    }
    const layers = splitAnimationStyleValueLayers(
      property,
      styleDecl.cascadedValue
    );
    if (layers.length === 0) {
      updates.push({ operation: "delete", property });
      continue;
    }
    const aligned = alignAnimationLayers(layers, primaryCount);
    aligned.splice(index, 1);
    if (aligned.length === 0) {
      updates.push({ operation: "delete", property });
    } else {
      const normalized =
        property !== "animation-name" && hasExplicitNameLayers
          ? syncLonghandHiddenFlags(aligned, remainingNameLayers)
          : aligned;
      if (normalized.length === 1 && normalized[0].type === "var") {
        updates.push({ operation: "set", property, value: normalized[0] });
      } else {
        updates.push({
          operation: "set",
          property,
          value: {
            type: "layers",
            value: normalized,
          },
        });
      }
    }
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

export const toggleAnimationEntry = (
  styles: ComputedStyleDecl[],
  index: number
) => {
  const nameLayers = getAnimationNameLayers(styles[0]);
  const hasExplicitNameLayers = nameLayers.length > 0;
  const primaryCount = getAnimationEntryCount(styles) || index + 1;

  if (hasExplicitNameLayers) {
    const nextNameLayers = nameLayers.map((item, itemIndex) => {
      if (itemIndex !== index) {
        return item;
      }
      if (item.hidden === true) {
        return withoutHiddenFlag(item);
      }
      return { ...item, hidden: true };
    });

    const batch = createBatchUpdate();
    for (const styleDecl of styles) {
      const property = styleDecl.property as AnimationLonghandProperty;
      if (
        property !== "animation-name" &&
        styleDecl.source.name === "default"
      ) {
        continue;
      }
      if (property === "animation-name") {
        batch.setProperty(property)({
          type: "layers",
          value: nextNameLayers,
        });
        continue;
      }
      const layers = splitAnimationStyleValueLayers(
        property,
        styleDecl.cascadedValue
      );
      if (layers.length === 0) {
        continue;
      }
      batch.setProperty(property)({
        type: "layers",
        value: syncLonghandHiddenFlags(
          alignAnimationLayers(layers, primaryCount),
          nextNameLayers
        ),
      });
    }
    batch.publish();
    return;
  }

  const isHidden = isAnimationEntryHidden(styles, index);
  const batch = createBatchUpdate();
  for (const styleDecl of styles) {
    const property = styleDecl.property as AnimationLonghandProperty;
    if (styleDecl.source.name === "default") {
      continue;
    }
    const aligned = getAlignedPropertyLayers(
      property,
      styleDecl.cascadedValue,
      primaryCount
    );
    const toggled = aligned.map((item, itemIndex) => {
      if (itemIndex !== index) {
        return item;
      }
      return isHidden ? withoutHiddenFlag(item) : { ...item, hidden: true };
    });
    batch.setProperty(property)({
      type: "layers",
      value: toggled,
    });
  }
  batch.publish();
};

export const swapAnimationEntries = (
  styles: ComputedStyleDecl[],
  oldIndex: number,
  newIndex: number
) => {
  const primaryCount = getAnimationEntryCount(styles);
  if (primaryCount < 2) {
    return;
  }
  const nameLayers = getAnimationNameLayers(styles[0]);
  const hasExplicitNameLayers = nameLayers.length > 0;
  const nextNameLayers = hasExplicitNameLayers ? [...nameLayers] : [];
  if (hasExplicitNameLayers) {
    const [movedName] = nextNameLayers.splice(oldIndex, 1);
    nextNameLayers.splice(newIndex, 0, movedName);
  }

  const batch = createBatchUpdate();
  for (const styleDecl of styles) {
    const property = styleDecl.property as AnimationLonghandProperty;
    if (styleDecl.source.name === "default") {
      continue;
    }
    if (property === "animation-name") {
      if (hasExplicitNameLayers) {
        batch.setProperty(property)({
          type: "layers",
          value: nextNameLayers,
        });
      }
      continue;
    }
    const aligned = getAlignedPropertyLayers(
      property,
      styleDecl.cascadedValue,
      primaryCount
    );
    const [moved] = aligned.splice(oldIndex, 1);
    aligned.splice(newIndex, 0, moved);
    batch.setProperty(property)({
      type: "layers",
      value: hasExplicitNameLayers
        ? syncLonghandHiddenFlags(aligned, nextNameLayers)
        : aligned,
    });
  }
  batch.publish();
};

export const resetAnimationEntryName = (
  animationNameDecl: ComputedStyleDecl,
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
  const currentItem = nameLayers[index];
  if (currentItem === undefined) {
    return;
  }
  if (currentItem.type === "keyword" && currentItem.value === "none") {
    return;
  }
  const initialName = propertiesData["animation-name"]
    .initial as LayerValueItem;
  const isHidden = currentItem.hidden === true;
  const nextLayers = [...nameLayers];
  nextLayers[index] = isHidden ? { ...initialName, hidden: true } : initialName;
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
};

const getCurrentAnimationNameDecl = (): ComputedStyleDecl | undefined => {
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
    if (tagMap !== undefined) {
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
        nextNestedTagStyles.set(tag!, nextTagMap);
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

export const clearAnimationEntryName = (
  styles: ComputedStyleDecl[],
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
  const isCleared = () => {
    const updatedDecl = getCurrentAnimationNameDecl();
    if (updatedDecl === undefined) {
      return false;
    }
    return (
      getAnimationItemName(getAnimationNameLayers(updatedDecl)[index]) ===
      "none"
    );
  };
  if (entryCount <= 1) {
    if (hasPlaybackStyles && hasCascadedAnimationNameAfterDelete() === false) {
      if (animationNameDecl.source.name !== "default") {
        publishStyleUpdates([
          {
            operation: "delete",
            property: "animation-name",
          },
        ]);
      }
      return isCleared();
    }
    const isHidden = nameLayers[index]?.hidden === true;
    const initialName = propertiesData["animation-name"]
      .initial as LayerValueItem;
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
    return isCleared();
  }
  if (nameLayers.length === 0) {
    return true;
  }
  const currentItem = nameLayers[index];
  if (
    currentItem === undefined ||
    (currentItem.type === "keyword" && currentItem.value === "none")
  ) {
    return true;
  }
  const initialName = propertiesData["animation-name"]
    .initial as LayerValueItem;
  const isHidden = currentItem.hidden === true;
  const nextLayers = [...nameLayers];
  nextLayers[index] = isHidden ? { ...initialName, hidden: true } : initialName;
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
  return isCleared();
};

export const selectAnimationEntryName = (
  styles: ComputedStyleDecl[],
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

  const initialName = propertiesData["animation-name"]
    .initial as LayerValueItem;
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
      const property = styleDecl.property as AnimationLonghandProperty;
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
  const updatedDecl = getCurrentAnimationNameDecl();
  if (updatedDecl === undefined) {
    return false;
  }
  return (
    getAnimationItemName(getAnimationNameLayers(updatedDecl)[index]) ===
    resolvedName
  );
};
