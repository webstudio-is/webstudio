import { validateSelector } from "@webstudio-is/css-data";
import {
  type Styles,
  type StyleDecl,
  getStyleDeclKey,
  styles,
} from "@webstudio-is/sdk";
import { parseGeneratedStyleDeclaration } from "../runtime/style-utils";

export { parseGeneratedStyleDeclaration };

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
