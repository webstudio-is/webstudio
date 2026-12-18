import { splitAnimationStyleValueLayers } from "@webstudio-is/css-data";
import type {
  CssStyleMap,
  LayerValueItem,
  StyleValue,
} from "@webstudio-is/css-engine";

const reinsertHiddenLayers = (
  original: StyleValue,
  layers: LayerValueItem[]
): boolean => {
  if (original.type !== "layers") {
    return false;
  }
  let inserted = false;
  original.value.forEach((layer, index) => {
    if (layer.hidden === true) {
      inserted = true;
      layers.splice(Math.min(index, layers.length), 0, layer);
    }
  });
  return inserted;
};

const preserveAnimationNameHiddenLayers = (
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
  if (originalLayers.every((layer) => layer.hidden !== true)) {
    return edited;
  }
  const editedLayers = splitAnimationStyleValueLayers("animation-name", edited);
  if (
    editedLayers.length === 0 &&
    !(edited.type === "keyword" && edited.value.toLowerCase() === "none")
  ) {
    return edited;
  }
  const nextLayers = [...editedLayers];
  if (reinsertHiddenLayers(original, nextLayers) === false) {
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

export const preserveLayerMetadata = (
  stored: CssStyleMap,
  initiallyParsed: CssStyleMap,
  edited: CssStyleMap
) => {
  const result = new Map(edited);
  for (const [property, value] of edited) {
    const original = stored.get(property);
    if (property === "animation-name") {
      const preserved = preserveAnimationNameHiddenLayers(original, value);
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
    reinsertHiddenLayers(original, layers);
    result.set(property, {
      ...value,
      value: layers,
    });
  }
  return result;
};
