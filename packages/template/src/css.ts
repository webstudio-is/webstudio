import {
  parseCss,
  parseCssAst,
  parseCssKeyframes,
  parseTemplateSelector,
} from "@webstudio-is/css-data";
import {
  toKeyframesProperty,
  type CssProperty,
  type StyleValue,
} from "@webstudio-is/css-engine";

export type TemplateStyleDecl = {
  breakpoint?: string;
  state?: string;
  property: CssProperty;
  value: StyleValue;
};

export const parseTemplateCss = (source: string): TemplateStyleDecl[] => {
  const cssString = `.styles{ ${source} }`;
  const ast = parseCssAst(cssString);
  if (ast === undefined) {
    return [];
  }
  const styles: TemplateStyleDecl[] = [];
  for (const { breakpoint, state, property, value } of parseCss(
    cssString,
    new Map(),
    ast,
    {
      parseSelector: parseTemplateSelector,
    }
  ).styles) {
    styles.push({ breakpoint, state, property: property, value });
  }
  for (const { breakpoint, name, value } of parseCssKeyframes(
    cssString,
    new Map(),
    { includeNestedRules: true },
    ast
  )) {
    styles.push({
      breakpoint,
      property: toKeyframesProperty(name),
      value,
    });
  }
  return styles;
};

export const css = (
  strings: TemplateStringsArray,
  ...values: string[]
): TemplateStyleDecl[] => {
  return parseTemplateCss(String.raw({ raw: strings }, ...values));
};
