import {
  collectAnimationNamesInStyleValue,
  getAnimationRewritableProperty,
  renameAnimationNamesInStyleValue,
  propertiesData,
  splitAnimationStyleValueLayers,
  validateKeyframesName,
} from "@webstudio-is/css-data";
import {
  createLocalKeyframesName,
  getLocalKeyframesCustomName,
  hyphenateProperty,
  isLegacyLocalKeyframesName,
  isLocalKeyframesName,
  isStatelessKeyframesState,
  toKeyframesProperty,
  toValue,
  type CssProperty,
  type LayerValueItem,
  type StyleValue,
} from "@webstudio-is/css-engine";
import { createId } from "@webstudio-is/sdk";
import { isStyleSourceLocked } from "@webstudio-is/project-build/runtime";
import { toast } from "@webstudio-is/design-system";
import { repeatUntil } from "~/shared/array-utils";
import {
  $selectedBreakpoint,
  $selectedInstance,
  $selectedOrLastStyleSourceSelector,
  $selectedStyleSource,
} from "~/shared/nano-states";
import { $styles } from "~/shared/sync/data-stores";
import type { ComputedStyleDecl } from "~/shared/style-object-model";
import {
  $availableKeyframeNames,
  defaultKeyframesValue,
} from "../../shared/model";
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

export const isLocalAnimationName = (
  name: string,
  globalKeyframeNames: readonly string[] = $availableKeyframeNames.get()
): boolean =>
  isLocalKeyframesName(name) ||
  (isLegacyLocalKeyframesName(name) &&
    globalKeyframeNames.includes(name) === false);

const isLocalKeyframeReferencedElsewhere = (
  localName: string,
  excludedStyleSourceId: string,
  excludedBreakpointId: string,
  excludedState: string | undefined
): boolean => {
  const normalizedExcludedState = excludedState ?? "";
  for (const styleDecl of $styles.get().values()) {
    if (
      styleDecl.styleSourceId === excludedStyleSourceId &&
      styleDecl.breakpointId === excludedBreakpointId &&
      (styleDecl.state ?? "") === normalizedExcludedState &&
      styleDecl.property === "animationName"
    ) {
      continue;
    }
    if (
      collectAnimationNamesInStyleValue(
        styleDecl.property,
        styleDecl.value
      ).has(localName)
    ) {
      return true;
    }
  }
  return false;
};

const shouldDeleteLocalKeyframe = (
  localName: string,
  remainingNames: ReadonlySet<string>
): boolean => {
  if (
    isLocalAnimationName(localName) === false ||
    remainingNames.has(localName)
  ) {
    return false;
  }
  const selectedBreakpoint = $selectedBreakpoint.get();
  const styleSourceSelector = $selectedOrLastStyleSourceSelector.get();
  if (selectedBreakpoint === undefined || styleSourceSelector === undefined) {
    return false;
  }
  return (
    isLocalKeyframeReferencedElsewhere(
      localName,
      styleSourceSelector.styleSourceId,
      selectedBreakpoint.id,
      styleSourceSelector.state
    ) === false
  );
};

const createLocalKeyframeDeletionUpdates = (
  localNames: Iterable<string>,
  remainingNames: ReadonlySet<string>
): StyleUpdate[] => {
  const styleSourceId = $selectedOrLastStyleSourceSelector.get()?.styleSourceId;
  if (styleSourceId === undefined) {
    return [];
  }
  const seen = new Set<string>();
  const updates: StyleUpdate[] = [];
  for (const localName of localNames) {
    if (
      seen.has(localName) ||
      shouldDeleteLocalKeyframe(localName, remainingNames) === false
    ) {
      continue;
    }
    seen.add(localName);
    const property = toKeyframesProperty(localName);
    const matchingBreakpoints = new Set<string>();
    for (const styleDecl of $styles.get().values()) {
      if (
        styleDecl.styleSourceId === styleSourceId &&
        styleDecl.property === property &&
        isStatelessKeyframesState(styleDecl.state)
      ) {
        matchingBreakpoints.add(styleDecl.breakpointId);
      }
    }
    for (const breakpoint of matchingBreakpoints) {
      updates.push({
        operation: "delete",
        breakpoint,
        property,
        stateless: true,
      });
    }
  }
  return updates;
};

export const getAnimationItemName = (
  item: LayerValueItem | undefined
): string =>
  item === undefined ? "none" : toValue({ ...item, hidden: false });

export const getAnimationLocalLabel = (
  nameLayer: LayerValueItem | undefined,
  index: number
): string => {
  const rawName = getAnimationItemName(nameLayer);
  return (
    getLocalKeyframesCustomName(rawName) ??
    (nameLayer?.type === "unparsed" ? nameLayer.label : undefined) ??
    `Animation ${index + 1}`
  );
};

export const getAnimationRowTitle = (
  nameLayer: LayerValueItem | undefined,
  index: number
): string => {
  const rawName = getAnimationItemName(nameLayer);
  return isLocalAnimationName(rawName)
    ? getAnimationLocalLabel(nameLayer, index)
    : rawName;
};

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

const stripLayerLabel = (layer: LayerValueItem): LayerValueItem => {
  if (layer.type !== "unparsed" || layer.label === undefined) {
    return layer;
  }
  const { label: _label, ...rest } = layer;
  return rest;
};

const renameLocalKeyframe = (oldName: string, newName: string): boolean => {
  const selectedInstance = $selectedInstance.get();
  const selectedStyleSource = $selectedStyleSource.get();
  const styleSourceSelector = $selectedOrLastStyleSourceSelector.get();
  if (
    selectedInstance === undefined ||
    selectedStyleSource === undefined ||
    styleSourceSelector === undefined ||
    isStyleSourceLocked(selectedStyleSource)
  ) {
    return false;
  }

  const styleSourceId = styleSourceSelector.styleSourceId;
  const oldProperty = toKeyframesProperty(oldName);
  const newProperty = toKeyframesProperty(newName);
  const declarations = Array.from($styles.get().values()).filter(
    (styleDecl) => styleDecl.styleSourceId === styleSourceId
  );
  const keyframesToRename = declarations.filter(
    (styleDecl) =>
      styleDecl.property === oldProperty &&
      styleDecl.value.type === "keyframes" &&
      isStatelessKeyframesState(styleDecl.state)
  );
  const updates: StyleUpdate[] = keyframesToRename.map((styleDecl) => ({
    operation: "set",
    breakpoint: styleDecl.breakpointId,
    property: newProperty,
    value: styleDecl.value,
    stateless: true,
  }));
  const renameMap = new Map([[oldName, newName]]);

  for (const styleDecl of declarations) {
    if (
      collectAnimationNamesInStyleValue(
        styleDecl.property,
        styleDecl.value
      ).has(oldName) === false
    ) {
      continue;
    }
    let value = renameAnimationNamesInStyleValue(
      styleDecl.property,
      styleDecl.value,
      renameMap
    );
    if (styleDecl.property === "animationName") {
      if (styleDecl.value.type === "layers" && value.type === "layers") {
        const originalLayers = styleDecl.value.value;
        value = {
          ...value,
          value: value.value.map((layer, index) =>
            getAnimationItemName(originalLayers[index]) === oldName
              ? stripLayerLabel(layer)
              : layer
          ),
        };
      } else if (value.type === "unparsed") {
        value = stripLayerLabel(value);
      }
    }
    const cssProperty = hyphenateProperty(styleDecl.property);
    const stateless = isStatelessKeyframesState(styleDecl.state);
    const state = stateless ? undefined : styleDecl.state;
    if (getAnimationRewritableProperty(styleDecl.property) === "animation") {
      updates.push({
        operation: "delete",
        breakpoint: styleDecl.breakpointId,
        state,
        stateless,
        property: cssProperty,
      });
    }
    updates.push({
      operation: "set",
      breakpoint: styleDecl.breakpointId,
      state,
      stateless,
      property: cssProperty,
      value,
      listed: styleDecl.listed,
    });
  }

  for (const styleDecl of keyframesToRename) {
    updates.push({
      operation: "delete",
      breakpoint: styleDecl.breakpointId,
      property: oldProperty,
      stateless: true,
    });
  }

  if (updates.length === 0) {
    return false;
  }
  publishStyleUpdates(updates);
  return true;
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
): { localName: string; nextIndex: number } | undefined => {
  if (styles[0].cascadedValue.type === "var") {
    toast.error("Cannot add styles to css variable");
    return;
  }
  const existingNameLayers = getAnimationNameLayers(styles[0]);
  const existingCount = existingNameLayers.length;
  const localName = createLocalKeyframesName(createId("nano"));
  const nextNameLayers: LayerValueItem[] = [
    ...existingNameLayers,
    { type: "unparsed", value: localName },
  ];
  const updates: StyleUpdate[] = [
    {
      operation: "set",
      property: toKeyframesProperty(localName),
      value: defaultKeyframesValue,
      stateless: true,
    },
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
  return { localName, nextIndex: existingCount };
};

export const deleteAnimationEntry = (
  styles: ComputedStyleDecl[],
  index: number
) => {
  const nameLayers = getAnimationNameLayers(styles[0]);
  const primaryCount = nameLayers.length || index + 1;
  const removedName = getAnimationItemName(nameLayers[index]);
  const remainingNameLayers = nameLayers.filter(
    (_, itemIndex) => itemIndex !== index
  );
  const remainingNames = new Set(
    remainingNameLayers.map((item) => getAnimationItemName(item))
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

  updates.push(
    ...createLocalKeyframeDeletionUpdates([removedName], remainingNames)
  );
  publishStyleUpdates(updates);
};

export const resetAnimationsSection = (styles: ComputedStyleDecl[]) => {
  const nameLayers = getAnimationNameLayers(styles[0]);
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
  if (
    styles[0].source.name === "local" ||
    styles[0].source.name === "overwritten"
  ) {
    updates.push(
      ...createLocalKeyframeDeletionUpdates(
        nameLayers.map((item) => getAnimationItemName(item)),
        new Set()
      )
    );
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
  const currentName = getAnimationItemName(currentItem);
  const updates: StyleUpdate[] = [];
  let remainingNames: ReadonlySet<string>;

  if (nameLayers.length <= 1) {
    updates.push({
      operation: "delete",
      property: "animation-name",
    });
    remainingNames = new Set();
  } else {
    if (currentItem.type === "keyword" && currentItem.value === "none") {
      return;
    }
    const initialName = propertiesData["animation-name"]
      .initial as LayerValueItem;
    const isHidden = currentItem.hidden === true;
    const nextLayers = [...nameLayers];
    nextLayers[index] = isHidden
      ? { ...initialName, hidden: true }
      : initialName;
    updates.push({
      operation: "set",
      property: "animation-name",
      value: {
        type: "layers",
        value: nextLayers,
      },
    });
    remainingNames = new Set(
      nextLayers
        .filter((_, itemIndex) => itemIndex !== index)
        .map((item) => getAnimationItemName(item))
    );
  }

  updates.push(
    ...createLocalKeyframeDeletionUpdates([currentName], remainingNames)
  );
  publishStyleUpdates(updates);
};

export const selectAnimationEntryName = (
  animationNameDecl: ComputedStyleDecl,
  index: number,
  selection:
    | { type: "local" }
    | { type: "label"; label: string }
    | { type: "name"; name: string }
): boolean => {
  const nameLayers = getAnimationNameLayers(animationNameDecl);
  const currentItem = nameLayers[index];
  const currentName = getAnimationItemName(currentItem);
  const isHidden = currentItem?.hidden === true;

  if (selection.type === "label") {
    if (
      !isLocalAnimationName(currentName) ||
      currentItem?.type !== "unparsed" ||
      (selection.label !== "" &&
        validateKeyframesName(selection.label).success === false)
    ) {
      return false;
    }
    if (
      selection.label === "" &&
      getLocalKeyframesCustomName(currentName) === undefined &&
      currentItem.label === undefined
    ) {
      return false;
    }
    const newName = createLocalKeyframesName(
      createId("nano"),
      selection.label || undefined
    );
    return renameLocalKeyframe(currentName, newName);
  }

  if (selection.type === "local") {
    if (isLocalAnimationName(currentName)) {
      return false;
    }
    const localName = createLocalKeyframesName(createId("nano"));
    const nextLayers = [...nameLayers];
    nextLayers[index] = {
      type: "unparsed",
      value: localName,
      ...(isHidden ? { hidden: true } : {}),
    };
    publishStyleUpdates([
      {
        operation: "set",
        property: toKeyframesProperty(localName),
        value: defaultKeyframesValue,
        stateless: true,
      },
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
  }

  const trimmed = selection.name.trim();
  if (
    trimmed === "" ||
    trimmed === currentName ||
    validateKeyframesName(trimmed).success === false ||
    isLocalKeyframesName(trimmed)
  ) {
    return false;
  }

  const nextLayers = [...nameLayers];
  nextLayers[index] = {
    type: "unparsed",
    value: trimmed,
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
  const remainingNames = new Set(
    nextLayers
      .filter((_, itemIndex) => itemIndex !== index)
      .map((item) => getAnimationItemName(item))
  );
  updates.push(
    ...createLocalKeyframeDeletionUpdates([currentName], remainingNames)
  );
  publishStyleUpdates(updates);
  return true;
};
