import { splitAnimationStyleValueLayers } from "@webstudio-is/css-data";
import {
  cssWideKeywords,
  type CssProperty,
  type CssStyleMap,
  type LayerValueItem,
  type StyleValue,
} from "@webstudio-is/css-engine";

const animationLayerProperties = new Set<CssProperty>([
  "animation-name",
  "animation-duration",
  "animation-timing-function",
  "animation-delay",
  "animation-iteration-count",
  "animation-direction",
  "animation-fill-mode",
  "animation-play-state",
  "animation-composition",
]);

const reinsertHiddenLayers = (
  originalLayers: readonly LayerValueItem[],
  layers: LayerValueItem[]
): boolean => {
  let inserted = false;
  originalLayers.forEach((layer, index) => {
    if (layer.hidden === true) {
      inserted = true;
      layers.splice(Math.min(index, layers.length), 0, layer);
    }
  });
  return inserted;
};

const preserveAnimationHiddenLayers = (
  property: CssProperty,
  original: StyleValue | undefined,
  edited: StyleValue
): StyleValue => {
  if (original === undefined) {
    return edited;
  }
  if (
    edited.type === "keyword" &&
    cssWideKeywords.has(edited.value.toLowerCase())
  ) {
    return edited;
  }
  const originalLayers = splitAnimationStyleValueLayers(property, original);
  if (originalLayers.every((layer) => layer.hidden !== true)) {
    return edited;
  }
  const editedLayers = splitAnimationStyleValueLayers(property, edited);
  if (
    editedLayers.length === 0 &&
    !(
      property === "animation-name" &&
      edited.type === "keyword" &&
      edited.value.toLowerCase() === "none"
    )
  ) {
    return edited;
  }
  const nextLayers = [...editedLayers];
  if (reinsertHiddenLayers(originalLayers, nextLayers) === false) {
    return edited;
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
    if (animationLayerProperties.has(property)) {
      const preserved = preserveAnimationHiddenLayers(
        property,
        original,
        value
      );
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
    reinsertHiddenLayers(original.value, layers);
    result.set(property, {
      ...value,
      value: layers,
    });
  }
  return result;
};
