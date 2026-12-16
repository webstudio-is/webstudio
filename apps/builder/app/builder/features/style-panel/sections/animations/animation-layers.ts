import {
  camelCaseProperty,
  collectAnimationNamesInStyleValue,
  renameAnimationNamesInStyleValue,
  propertiesData,
  splitAnimationStyleValueLayers,
} from "@webstudio-is/css-data";
import {
  createLocalKeyframesName,
  getLocalKeyframesCustomName,
  isLocalKeyframesName,
  isValidKeyframesName,
  toKeyframesProperty,
  toValue,
  type CssProperty,
  type KeyframesValue,
  type LayerValueItem,
  type StyleValue,
} from "@webstudio-is/css-engine";
import { createId } from "@webstudio-is/sdk";
import { isStyleSourceLocked } from "@webstudio-is/project-build/runtime";
import { toast } from "@webstudio-is/design-system";
import { $ephemeralStyles } from "~/canvas/stores";
import { repeatUntil } from "~/shared/array-utils";
import {
  executeRuntimeMutationSequence,
  type RuntimeMutationOperation,
} from "~/shared/instance-utils/data";
import {
  $selectedBreakpoint,
  $selectedInstance,
  $selectedOrLastStyleSourceSelector,
  $selectedStyleSource,
} from "~/shared/nano-states";
import { $styles } from "~/shared/sync/data-stores";
import type { ComputedStyleDecl } from "~/shared/style-object-model";
import {
  createBatchUpdate,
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

export const defaultKeyframesValue: KeyframesValue = {
  type: "keyframes",
  value: [
    { offset: 0, styles: {} },
    { offset: 1, styles: {} },
  ],
};

type ScopedStyleUpdate =
  | {
      operation: "set";
      property: CssProperty;
      value: StyleValue;
      stateless?: boolean;
    }
  | {
      operation: "delete";
      property: CssProperty;
      stateless?: boolean;
    };

const publishScopedUpdates = (
  updates: ScopedStyleUpdate[],
  options?: StyleUpdateOptions
) => {
  if (updates.length === 0) {
    return;
  }
  const selectedInstance = $selectedInstance.get();
  const selectedBreakpoint = $selectedBreakpoint.get();
  const selectedStyleSource = $selectedStyleSource.get();
  const styleSourceSelector = $selectedOrLastStyleSourceSelector.get();

  if (
    selectedInstance === undefined ||
    selectedBreakpoint === undefined ||
    selectedStyleSource === undefined ||
    styleSourceSelector === undefined
  ) {
    return;
  }

  if (isStyleSourceLocked(selectedStyleSource)) {
    if (options?.isEphemeral) {
      $ephemeralStyles.set([]);
    }
    return;
  }

  if (options?.isEphemeral) {
    const ephemeralStyles: ReturnType<typeof $ephemeralStyles.get> = [];
    for (const update of updates) {
      if (update.operation === "set") {
        ephemeralStyles.push({
          breakpointId: selectedBreakpoint.id,
          styleSourceId: styleSourceSelector.styleSourceId,
          state: update.stateless ? undefined : styleSourceSelector.state,
          property: camelCaseProperty(update.property),
          value: update.value,
          listed: options.listed,
        });
      }
    }
    $ephemeralStyles.set(ephemeralStyles);
    return;
  }

  $ephemeralStyles.set([]);
  const instanceId = selectedInstance.id;
  const breakpoint = selectedBreakpoint.id;
  const setUpdates = updates.filter((update) => update.operation === "set");
  const deleteUpdates = updates.filter(
    (update) => update.operation === "delete"
  );

  const operations: RuntimeMutationOperation[] = [];
  if (setUpdates.length > 0) {
    const inputUpdates = setUpdates.map((update) => {
      const state = update.stateless ? undefined : styleSourceSelector.state;
      return {
        instanceId,
        breakpoint,
        ...(state !== undefined && state !== "" ? { state } : {}),
        property: camelCaseProperty(update.property),
        value: update.value,
        ...(options?.listed !== undefined ? { listed: options.listed } : {}),
      };
    });
    operations.push({
      id:
        selectedStyleSource.type === "local"
          ? "styles.updateDeclarations"
          : "styles.updateSelectedDeclarations",
      input: {
        updates:
          selectedStyleSource.type === "local"
            ? inputUpdates
            : inputUpdates.map((update) => ({
                ...update,
                styleSourceId: selectedStyleSource.id,
              })),
      },
    });
  }

  if (deleteUpdates.length > 0) {
    const inputDeletions = deleteUpdates.map((update) => {
      const state = update.stateless ? undefined : styleSourceSelector.state;
      return {
        instanceId,
        breakpoint,
        ...(state !== undefined && state !== "" ? { state } : {}),
        property: camelCaseProperty(update.property),
      };
    });
    operations.push({
      id:
        selectedStyleSource.type === "local"
          ? "styles.deleteDeclarations"
          : "styles.deleteSelectedDeclarations",
      input: {
        deletions:
          selectedStyleSource.type === "local"
            ? inputDeletions
            : inputDeletions.map((deletion) => ({
                ...deletion,
                styleSourceId: selectedStyleSource.id,
              })),
      },
    });
  }

  executeRuntimeMutationSequence(operations);
};

const isLocalKeyframeReferencedElsewhere = (
  localName: string,
  excludedStyleSourceId: string,
  excludedBreakpointId: string,
  excludedState: string | undefined
): boolean => {
  const normalizedExcludedState = excludedState ?? "";
  for (const styleDecl of $styles.get().values()) {
    if (styleDecl.styleSourceId !== excludedStyleSourceId) {
      continue;
    }
    if (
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

export const setLocalKeyframesValue = (
  localName: string,
  value: KeyframesValue,
  options?: StyleUpdateOptions
) => {
  publishScopedUpdates(
    [
      {
        operation: "set",
        property: toKeyframesProperty(localName),
        value,
        stateless: true,
      },
    ],
    options
  );
};

export const getAnimationDefaultRowTitle = (
  rawName: string,
  index: number,
  label?: string
): string =>
  isLocalKeyframesName(rawName)
    ? (getLocalKeyframesCustomName(rawName) ??
      label ??
      `Animation ${index + 1}`)
    : rawName;

export const getAnimationNameLayers = (
  animationNameDecl: ComputedStyleDecl
): LayerValueItem[] =>
  splitAnimationStyleValueLayers(
    "animation-name",
    animationNameDecl.cascadedValue
  );

export const getAnimationPropertyLayers = (
  styles: ComputedStyleDecl[],
  property: AnimationLonghandProperty
): LayerValueItem[] => {
  const nameLayers = getAnimationNameLayers(styles[0]);
  if (property === "animation-name") {
    return nameLayers;
  }
  const styleDecl = styles.find((decl) => decl.property === property);
  const definedLayers =
    styleDecl !== undefined
      ? splitAnimationStyleValueLayers(property, styleDecl.cascadedValue)
      : [];
  const layers =
    definedLayers.length > 0
      ? definedLayers
      : [propertiesData[property].initial as LayerValueItem];
  return repeatUntil(layers, nameLayers.length);
};

export const getAnimationItemName = (
  item: LayerValueItem | undefined
): string =>
  item === undefined ? "none" : toValue({ ...item, hidden: false });

const renameLocalKeyframe = (oldName: string, newName: string) => {
  const selectedInstance = $selectedInstance.get();
  const selectedStyleSource = $selectedStyleSource.get();
  const styleSourceSelector = $selectedOrLastStyleSourceSelector.get();
  if (
    selectedInstance === undefined ||
    selectedStyleSource === undefined ||
    styleSourceSelector === undefined ||
    isStyleSourceLocked(selectedStyleSource)
  ) {
    return;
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
      (styleDecl.state === undefined || styleDecl.state === "")
  );
  const updates: Array<{
    instanceId: string;
    breakpoint: string;
    state?: string;
    property: string;
    value: StyleValue;
    listed?: boolean;
  }> = keyframesToRename.map((styleDecl) => ({
    instanceId: selectedInstance.id,
    breakpoint: styleDecl.breakpointId,
    property: newProperty,
    value: styleDecl.value,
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
    if (
      styleDecl.property === "animationName" &&
      styleDecl.value.type === "layers" &&
      value.type === "layers"
    ) {
      const originalLayers = styleDecl.value.value;
      value = {
        ...value,
        value: value.value.map((layer, index) => {
          if (getAnimationItemName(originalLayers[index]) !== oldName) {
            return layer;
          }
          if (layer.type !== "unparsed" || layer.label === undefined) {
            return layer;
          }
          const { label: _label, ...renamedLayer } = layer;
          return renamedLayer;
        }),
      };
    }
    updates.push({
      instanceId: selectedInstance.id,
      breakpoint: styleDecl.breakpointId,
      ...(styleDecl.state === undefined || styleDecl.state === ""
        ? {}
        : { state: styleDecl.state }),
      property: camelCaseProperty(styleDecl.property),
      value,
      ...(styleDecl.listed === undefined ? {} : { listed: styleDecl.listed }),
    });
  }

  const deletions = keyframesToRename.map((styleDecl) => ({
    instanceId: selectedInstance.id,
    breakpoint: styleDecl.breakpointId,
    property: camelCaseProperty(oldProperty),
  }));
  const operations: RuntimeMutationOperation[] = [];
  if (updates.length > 0) {
    operations.push(
      selectedStyleSource.type === "local"
        ? { id: "styles.updateDeclarations", input: { updates } }
        : {
            id: "styles.updateSelectedDeclarations",
            input: {
              updates: updates.map((update) => ({
                ...update,
                styleSourceId: selectedStyleSource.id,
              })),
            },
          }
    );
  }
  if (deletions.length > 0) {
    operations.push(
      selectedStyleSource.type === "local"
        ? { id: "styles.deleteDeclarations", input: { deletions } }
        : {
            id: "styles.deleteSelectedDeclarations",
            input: {
              deletions: deletions.map((deletion) => ({
                ...deletion,
                styleSourceId: selectedStyleSource.id,
              })),
            },
          }
    );
  }
  if (operations.length > 0) {
    $ephemeralStyles.set([]);
    executeRuntimeMutationSequence(operations);
  }
};

export const setAnimationLayerItem = (
  styleDecl: ComputedStyleDecl,
  index: number,
  newItem: StyleValue,
  options?: StyleUpdateOptions
) => {
  const property = styleDecl.property as AnimationLonghandProperty;
  const unpacked =
    newItem.type === "layers"
      ? newItem.value[0]
      : splitAnimationStyleValueLayers(property, newItem)[0];
  if (unpacked === undefined) {
    return;
  }
  const existingLayers = splitAnimationStyleValueLayers(
    property,
    styleDecl.cascadedValue
  );
  const baseLayers =
    existingLayers.length > 0
      ? existingLayers
      : [propertiesData[property].initial as LayerValueItem];
  const nextLayers =
    existingLayers.length > index
      ? [...existingLayers]
      : repeatUntil(baseLayers, index + 1);
  nextLayers[index] = unpacked;

  const batch = createBatchUpdate();
  batch.setProperty(property)({
    type: "layers",
    value: nextLayers,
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

  const updates: ScopedStyleUpdate[] = [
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
        value: [...existingNameLayers, { type: "unparsed", value: localName }],
      },
    },
  ];

  publishScopedUpdates(updates);
  return { localName, nextIndex: existingCount };
};

export const deleteAnimationEntry = (
  styles: ComputedStyleDecl[],
  index: number
) => {
  const nameLayers = getAnimationNameLayers(styles[0]);
  const primaryCount = nameLayers.length || index + 1;
  const removedName = getAnimationItemName(nameLayers[index]);
  const remainingNames = new Set(
    nameLayers
      .filter((_, itemIndex) => itemIndex !== index)
      .map((item) => getAnimationItemName(item))
  );

  const updates: ScopedStyleUpdate[] = [];
  for (const styleDecl of styles) {
    const property = styleDecl.property as AnimationLonghandProperty;
    const layers = splitAnimationStyleValueLayers(
      property,
      styleDecl.cascadedValue
    );
    if (layers.length === 0) {
      updates.push({ operation: "delete", property });
      continue;
    }
    const aligned = repeatUntil(layers, primaryCount);
    aligned.splice(index, 1);
    if (aligned.length === 0) {
      updates.push({ operation: "delete", property });
    } else if (aligned.length === 1 && aligned[0].type === "var") {
      updates.push({ operation: "set", property, value: aligned[0] });
    } else {
      updates.push({
        operation: "set",
        property,
        value: {
          type: "layers",
          value: aligned,
        },
      });
    }
  }

  const selectedBreakpoint = $selectedBreakpoint.get();
  const styleSourceSelector = $selectedOrLastStyleSourceSelector.get();
  if (
    isLocalKeyframesName(removedName) &&
    remainingNames.has(removedName) === false &&
    (selectedBreakpoint === undefined ||
      styleSourceSelector === undefined ||
      isLocalKeyframeReferencedElsewhere(
        removedName,
        styleSourceSelector.styleSourceId,
        selectedBreakpoint.id,
        styleSourceSelector.state
      ) === false)
  ) {
    updates.push({
      operation: "delete",
      property: toKeyframesProperty(removedName),
      stateless: true,
    });
  }
  publishScopedUpdates(updates);
};

export const toggleAnimationEntry = (
  styles: ComputedStyleDecl[],
  index: number
) => {
  const nameLayers = getAnimationNameLayers(styles[0]);
  const primaryCount = nameLayers.length || index + 1;
  const isHidden = nameLayers[index]?.hidden === true;
  const nextHiddenStates = Array.from({ length: primaryCount }, (_, idx) =>
    idx === index ? !isHidden : nameLayers[idx]?.hidden === true
  );
  const allHidden = nextHiddenStates.every(Boolean);

  const batch = createBatchUpdate();
  for (const styleDecl of styles) {
    const property = styleDecl.property as AnimationLonghandProperty;
    const layers = splitAnimationStyleValueLayers(
      property,
      styleDecl.cascadedValue
    );
    if (layers.length === 0) {
      continue;
    }
    const aligned = repeatUntil(layers, primaryCount).map((item, itemIndex) => {
      const copy = structuredClone(item);
      if (property === "animation-name") {
        copy.hidden = nextHiddenStates[itemIndex];
      } else {
        // When every animation entry is hidden, animation-name serializes to
        // "none" and disables all animations; keep playback longhands unhidden
        // so they never serialize to invalid CSS like `animation-duration: none`.
        copy.hidden = allHidden ? false : nextHiddenStates[itemIndex];
      }
      return copy;
    });
    batch.setProperty(property)({
      type: "layers",
      value: aligned,
    });
  }
  batch.publish();
};

export const swapAnimationEntries = (
  styles: ComputedStyleDecl[],
  oldIndex: number,
  newIndex: number
) => {
  if (styles[0].cascadedValue.type === "var") {
    toast.error("Cannot reorder styles from css variable");
    return;
  }
  const nameLayers = getAnimationNameLayers(styles[0]);
  const primaryCount = nameLayers.length;
  if (primaryCount < 2) {
    return;
  }

  const batch = createBatchUpdate();
  for (const styleDecl of styles) {
    const property = styleDecl.property as AnimationLonghandProperty;
    const layers = splitAnimationStyleValueLayers(
      property,
      styleDecl.cascadedValue
    );
    const base =
      layers.length > 0
        ? layers
        : [propertiesData[property].initial as LayerValueItem];
    const aligned = repeatUntil(base, primaryCount);
    const [moved] = aligned.splice(oldIndex, 1);
    aligned.splice(newIndex, 0, moved);
    batch.setProperty(property)({
      type: "layers",
      value: aligned,
    });
  }
  batch.publish();
};

export const selectAnimationEntryName = (
  animationNameDecl: ComputedStyleDecl,
  index: number,
  selection:
    | { type: "local" }
    | { type: "label"; label: string }
    | { type: "name"; name: string }
) => {
  const nameLayers = getAnimationNameLayers(animationNameDecl);
  const currentItem = nameLayers[index];
  const currentName = getAnimationItemName(currentItem);
  const isHidden = currentItem?.hidden === true;

  if (selection.type === "label") {
    if (
      !isLocalKeyframesName(currentName) ||
      currentItem?.type !== "unparsed" ||
      (selection.label !== "" &&
        isValidKeyframesName(selection.label) === false)
    ) {
      return;
    }
    const newName = createLocalKeyframesName(
      createId("nano"),
      selection.label || undefined
    );
    renameLocalKeyframe(currentName, newName);
    return;
  }

  if (selection.type === "local") {
    if (isLocalKeyframesName(currentName)) {
      return;
    }
    const localName = createLocalKeyframesName(createId("nano"));
    const nextLayers = [...nameLayers];
    nextLayers[index] = {
      type: "unparsed",
      value: localName,
      ...(isHidden ? { hidden: true } : {}),
    };
    publishScopedUpdates([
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
    return;
  }

  const trimmed = selection.name.trim();
  if (trimmed === "" || trimmed === currentName) {
    return;
  }
  const lower = trimmed.toLowerCase();
  if (
    lower !== "none" &&
    (isValidKeyframesName(trimmed) === false || isLocalKeyframesName(trimmed))
  ) {
    return;
  }

  const nextItem: LayerValueItem =
    lower === "none"
      ? {
          type: "keyword",
          value: "none",
          ...(isHidden ? { hidden: true } : {}),
        }
      : {
          type: "unparsed",
          value: trimmed,
          ...(isHidden ? { hidden: true } : {}),
        };
  const nextLayers = [...nameLayers];
  nextLayers[index] = nextItem;
  const updates: ScopedStyleUpdate[] = [
    {
      operation: "set",
      property: "animation-name",
      value: {
        type: "layers",
        value: nextLayers,
      },
    },
  ];

  const selectedBreakpoint = $selectedBreakpoint.get();
  const styleSourceSelector = $selectedOrLastStyleSourceSelector.get();
  if (
    isLocalKeyframesName(currentName) &&
    nextLayers.some(
      (item, itemIndex) =>
        itemIndex !== index && getAnimationItemName(item) === currentName
    ) === false &&
    (selectedBreakpoint === undefined ||
      styleSourceSelector === undefined ||
      isLocalKeyframeReferencedElsewhere(
        currentName,
        styleSourceSelector.styleSourceId,
        selectedBreakpoint.id,
        styleSourceSelector.state
      ) === false)
  ) {
    updates.push({
      operation: "delete",
      property: toKeyframesProperty(currentName),
      stateless: true,
    });
  }
  publishScopedUpdates(updates);
};
