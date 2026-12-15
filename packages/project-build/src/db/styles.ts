import {
  generateStyleMap,
  getKeyframesName,
  hyphenateProperty,
  isKeyframesProperty,
  isValidKeyframesName,
  toValue,
} from "@webstudio-is/css-engine";
import {
  parseSingleCssDeclaration,
  validateSelector,
} from "@webstudio-is/css-data";
import {
  type Styles,
  type StyleDecl,
  getStyleDeclKey,
  styles,
} from "@webstudio-is/sdk";

export const parseGeneratedStyleDeclaration = ({
  property,
  value,
  state,
}: StyleDecl): {
  declaration?: { property: string; value: string };
  errors: string[];
} => {
  if (isKeyframesProperty(property)) {
    if (state !== undefined && state !== "") {
      return {
        errors: ["Keyframes declarations cannot have a state selector"],
      };
    }
    const name = getKeyframesName(property);
    if (isValidKeyframesName(name) === false) {
      return { errors: ["Invalid keyframes name"] };
    }
    if (value.type !== "keyframes") {
      return { errors: ["Expected keyframes style value"] };
    }
    for (const keyframe of value.value) {
      if (
        keyframe.offset !== undefined &&
        (Number.isFinite(keyframe.offset) === false ||
          keyframe.offset < 0 ||
          keyframe.offset > 1)
      ) {
        return { errors: ["Invalid keyframe offset"] };
      }
      for (const [stopProperty, stopValue] of Object.entries(keyframe.styles)) {
        if (isKeyframesProperty(stopProperty)) {
          return { errors: ["Nested keyframes are not allowed"] };
        }
        const stopResult = parseGeneratedStyleDeclaration({
          styleSourceId: "",
          breakpointId: "",
          property: stopProperty as StyleDecl["property"],
          value: stopValue,
        });
        if (stopResult.errors.length > 0) {
          return stopResult;
        }
      }
    }
    return {
      declaration: { property, value: toValue(value) },
      errors: [],
    };
  }
  const declarationCss = generateStyleMap(new Map([[property, value]]));
  return parseSingleCssDeclaration(declarationCss, hyphenateProperty(property));
};

export const writableStyles = styles.refine((value) =>
  Array.from(value.values()).every(
    (style) =>
      parseGeneratedStyleDeclaration(style).errors.length === 0 &&
      (style.state === undefined ||
        style.state === "" ||
        validateSelector(style.state).success)
  )
);

export const parseStyles = (stylesString: string): Styles => {
  const stylesList = JSON.parse(stylesString) as StyleDecl[];
  return new Map(stylesList.map((item) => [getStyleDeclKey(item), item]));
};

export const serializeStyles = (stylesMap: Styles) => {
  const stylesList: StyleDecl[] = Array.from(stylesMap.values());
  return JSON.stringify(stylesList);
};
