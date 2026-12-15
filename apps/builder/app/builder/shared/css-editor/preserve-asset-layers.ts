import { splitAnimationStyleValueLayers } from "@webstudio-is/css-data";
import type {
  CssStyleMap,
  LayerValueItem,
  StyleValue,
} from "@webstudio-is/css-engine";

const getLayerLabel = (
  item: LayerValueItem | undefined
): string | undefined => {
  if (
    item !== undefined &&
    (item.type === "unparsed" ||
      item.type === "keyword" ||
      item.type === "var") &&
    item.label !== undefined &&
    item.label.trim() !== ""
  ) {
    return item.label;
  }
  return undefined;
};

const preserveAnimationNameLayerMetadata = (
  original: StyleValue | undefined,
  edited: StyleValue
): StyleValue => {
  if (original === undefined) {
    return edited;
  }
  const originalLayers = splitAnimationStyleValueLayers(
    "animation-name",
    original
  );
  if (
    originalLayers.every(
      (layer) => getLayerLabel(layer) === undefined && layer.hidden !== true
    )
  ) {
    return edited;
  }
  const editedLayers = splitAnimationStyleValueLayers("animation-name", edited);
  if (editedLayers.length === 0) {
    return edited;
  }
  const visibleOriginalLayers = originalLayers.filter(
    (layer) => layer.hidden !== true
  );
  let preservedMetadata = false;
  const nextLayers: LayerValueItem[] = editedLayers.map((layer, index) => {
    const label = getLayerLabel(visibleOriginalLayers[index]);
    if (
      label !== undefined &&
      (layer.type === "unparsed" ||
        layer.type === "keyword" ||
        layer.type === "var")
    ) {
      preservedMetadata = true;
      return { ...layer, label };
    }
    return layer;
  });
  if (original.type === "layers") {
    original.value.forEach((layer, index) => {
      if (layer.hidden === true) {
        preservedMetadata = true;
        nextLayers.splice(Math.min(index, nextLayers.length), 0, layer);
      }
    });
  }
  if (preservedMetadata === false) {
    return edited;
  }
  if (
    nextLayers.length === 1 &&
    edited.type === "var" &&
    nextLayers[0].type === "var"
  ) {
    return nextLayers[0];
  }
  return {
    type: "layers",
    value: nextLayers,
  };
};

export const preserveAssetLayers = (
  stored: CssStyleMap,
  initiallyParsed: CssStyleMap,
  edited: CssStyleMap
) => {
  const result = new Map(edited);
  for (const [property, value] of edited) {
    const original = stored.get(property);
    if (property === "animation-name") {
      const preserved = preserveAnimationNameLayerMetadata(original, value);
      if (preserved !== value) {
        result.set(property, preserved);
      }
      continue;
    }
    const initial = initiallyParsed.get(property);
    if (
      original?.type !== "layers" ||
      initial?.type !== "layers" ||
      value.type !== "layers"
    ) {
      continue;
    }
    const visible = original.value.filter((layer) => layer.hidden !== true);
    if (visible.length !== initial.value.length) {
      continue;
    }
    const layers = [...value.value];
    let nextAssetIndex = 0;
    visible.forEach((storedLayer, index) => {
      const initialLayer = initial.value[index];
      if (
        storedLayer.type !== "image" ||
        storedLayer.value.type !== "asset" ||
        initialLayer.type !== "keyword" ||
        initialLayer.value !== "none"
      ) {
        return;
      }
      const assetIndex =
        index >= nextAssetIndex &&
        layers[index]?.type === "keyword" &&
        layers[index].value === "none"
          ? index
          : layers.findIndex(
              (layer, position) =>
                position >= nextAssetIndex &&
                layer.type === "keyword" &&
                layer.value === "none"
            );
      if (
        assetIndex >= 0 &&
        layers[assetIndex].type === "keyword" &&
        layers[assetIndex].value === "none"
      ) {
        layers[assetIndex] = storedLayer;
        nextAssetIndex = assetIndex + 1;
      }
    });
    original.value.forEach((layer, index) => {
      if (layer.hidden === true) {
        layers.splice(Math.min(index, layers.length), 0, layer);
      }
    });
    result.set(property, {
      ...value,
      value: layers,
    });
  }
  return result;
};
