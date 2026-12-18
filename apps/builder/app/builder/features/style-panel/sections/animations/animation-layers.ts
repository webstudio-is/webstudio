import {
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
import { repeatUntil } from "~/shared/array-utils";
import type { ComputedStyleDecl } from "~/shared/style-object-model";
import { $availableKeyframeNames } from "../../shared/model";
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
): string =>
  item === undefined ? "none" : toValue({ ...item, hidden: false });

export const getAnimationNameLayers = (
  animationNameDecl: ComputedStyleDecl
): LayerValueItem[] =>
  splitAnimationStyleValueLayers(
    "animation-name",
    animationNameDecl.cascadedValue
  );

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
    return getAnimationNameLayers(styles[0]);
  }
  const count = primaryCount ?? getAnimationNameLayers(styles[0]).length;
  const styleDecl = styles.find((decl) => decl.property === property);
  if (styleDecl === undefined) {
    return alignAnimationLayers(
      [propertiesData[property].initial as LayerValueItem],
      count
    );
  }
  return getAlignedPropertyLayers(property, styleDecl.cascadedValue, count);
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
    if (item.hidden !== undefined) {
      const { hidden: _hidden, ...visible } = item;
      return visible as LayerValueItem;
    }
    return item;
  });
};

export const setAnimationLayerItem = (
  styleDecl: ComputedStyleDecl,
  index: number,
  newItem: StyleValue,
  options?: StyleUpdateOptions,
  nameLayers?: LayerValueItem[]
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
    property !== "animation-name" && nameLayers !== undefined
      ? Math.max(nameLayers.length, index + 1)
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
  nextLayers[index] = unpacked;

  const syncedLayers =
    property !== "animation-name" && nameLayers !== undefined
      ? syncLonghandHiddenFlags(nextLayers, nameLayers)
      : nextLayers;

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
  const existingCount = existingNameLayers.length;
  const firstAvailableName = $availableKeyframeNames.get()[0];
  const nextNameItem: LayerValueItem =
    firstAvailableName !== undefined
      ? { type: "unparsed", value: firstAvailableName }
      : { type: "keyword", value: "none" };
  const nextNameLayers: LayerValueItem[] = [
    ...existingNameLayers,
    nextNameItem,
  ];
  const updates: StyleUpdate[] = [
    {
      operation: "set",
      property: "animation-name",
      value: {
        type: "layers",
        value: nextNameLayers,
      },
    },
  ];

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
          value: syncLonghandHiddenFlags(aligned, nextNameLayers),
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
  const primaryCount = nameLayers.length || index + 1;
  const remainingNameLayers = nameLayers.filter(
    (_, itemIndex) => itemIndex !== index
  );

  const updates: StyleUpdate[] = [];
  for (const styleDecl of styles) {
    const property = styleDecl.property as AnimationLonghandProperty;
    if (property !== "animation-name" && styleDecl.source.name === "default") {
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
        property !== "animation-name"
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
  const primaryCount = nameLayers.length || index + 1;
  const nextNameLayers = nameLayers.map((item, itemIndex) => {
    if (itemIndex !== index) {
      return item;
    }
    if (item.hidden === true) {
      const { hidden: _hidden, ...visible } = item;
      return visible as LayerValueItem;
    }
    return { ...item, hidden: true };
  });

  const batch = createBatchUpdate();
  for (const styleDecl of styles) {
    const property = styleDecl.property as AnimationLonghandProperty;
    if (property !== "animation-name" && styleDecl.source.name === "default") {
      continue;
    }
    if (property === "animation-name") {
      if (nextNameLayers.length > 0) {
        batch.setProperty(property)({
          type: "layers",
          value: nextNameLayers,
        });
      }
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
};

export const swapAnimationEntries = (
  styles: ComputedStyleDecl[],
  oldIndex: number,
  newIndex: number
) => {
  const nameLayers = getAnimationNameLayers(styles[0]);
  const primaryCount = nameLayers.length;
  if (primaryCount < 2) {
    return;
  }
  const nextNameLayers = [...nameLayers];
  const [movedName] = nextNameLayers.splice(oldIndex, 1);
  nextNameLayers.splice(newIndex, 0, movedName);

  const batch = createBatchUpdate();
  for (const styleDecl of styles) {
    const property = styleDecl.property as AnimationLonghandProperty;
    if (property !== "animation-name" && styleDecl.source.name === "default") {
      continue;
    }
    if (property === "animation-name") {
      batch.setProperty(property)({
        type: "layers",
        value: nextNameLayers,
      });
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
      value: syncLonghandHiddenFlags(aligned, nextNameLayers),
    });
  }
  batch.publish();
};

export const resetAnimationEntryName = (
  animationNameDecl: ComputedStyleDecl,
  index: number
) => {
  const nameLayers = getAnimationNameLayers(animationNameDecl);
  const currentItem = nameLayers[index];
  if (currentItem === undefined) {
    return;
  }
  if (nameLayers.length <= 1) {
    publishStyleUpdates([
      {
        operation: "delete",
        property: "animation-name",
      },
    ]);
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

export const selectAnimationEntryName = (
  animationNameDecl: ComputedStyleDecl,
  index: number,
  name: string
): boolean => {
  const nameLayers = getAnimationNameLayers(animationNameDecl);
  const currentItem = nameLayers[index];
  const currentName = getAnimationItemName(currentItem);
  const isHidden = currentItem?.hidden === true;

  const trimmed = name.trim();
  if (
    trimmed === "" ||
    trimmed === currentName ||
    validateKeyframesName(trimmed).success === false ||
    $availableKeyframeNames.get().includes(trimmed) === false
  ) {
    return false;
  }

  const nextLayers = [...nameLayers];
  nextLayers[index] = {
    type: "unparsed",
    value: trimmed,
    ...(isHidden ? { hidden: true } : {}),
  };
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
