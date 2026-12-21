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
): void => {
  originalLayers.forEach((layer, index) => {
    if (layer.hidden === true) {
      layers.splice(Math.min(index, layers.length), 0, layer);
    }
  });
};

const isCssWideKeywordValue = (value: StyleValue): boolean =>
  (value.type === "keyword" || value.type === "unparsed") &&
  cssWideKeywords.has(value.value.trim().toLowerCase());

const singleNoneLayerProperties = new Set<CssProperty>([
  "box-shadow",
  "text-shadow",
  "transition-property",
]);

const isNoneValueItem = (value: StyleValue | undefined): boolean =>
  value !== undefined &&
  (value.type === "keyword" || value.type === "unparsed") &&
  value.value.trim().toLowerCase() === "none";

const isSingleNoneValue = (value: StyleValue | undefined): boolean =>
  isNoneValueItem(value) ||
  (value?.type === "layers" &&
    value.value.length === 1 &&
    isNoneValueItem(value.value[0]));

const preserveAnimationHiddenLayers = (
  property: CssProperty,
  original: StyleValue | undefined,
  edited: StyleValue
): StyleValue => {
  if (original === undefined) {
    return edited;
  }
  if (isCssWideKeywordValue(edited)) {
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
  reinsertHiddenLayers(originalLayers, nextLayers);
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
    if (original?.type !== "layers" || isCssWideKeywordValue(value)) {
      continue;
    }
    const initial = initiallyParsed.get(property);
    const visible = original.value.filter((layer) => layer.hidden !== true);
    if (visible.length === 0) {
      if (initial !== undefined && isSingleNoneValue(initial) === false) {
        continue;
      }
      if (original.value.every((layer) => layer.hidden !== true)) {
        continue;
      }
      const layers: LayerValueItem[] = isSingleNoneValue(value)
        ? []
        : value.type === "layers"
          ? [...value.value]
          : [value as LayerValueItem];
      reinsertHiddenLayers(original.value, layers);
      result.set(property, {
        type: "layers",
        value: layers,
      });
      continue;
    }
    if (
      singleNoneLayerProperties.has(property) &&
      isSingleNoneValue(value) &&
      original.value.some((layer) => layer.hidden === true)
    ) {
      const layers: LayerValueItem[] = [];
      reinsertHiddenLayers(original.value, layers);
      result.set(property, {
        type: "layers",
        value: layers,
      });
      continue;
    }
    if (initial?.type !== "layers" || value.type !== "layers") {
      continue;
    }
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
