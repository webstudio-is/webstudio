import { kebabCase } from "change-case";
import {
  createRegularStyleSheet,
  generateAtomic,
  getKeyframesName,
  isAllowedKeyframesScope,
  isKeyframesProperty,
  isStatelessKeyframesState,
  type KeyframesProperty,
  type KeyframesValue,
  type NestingRule,
  type StyleSheetRegular,
  type TransformValue,
} from "@webstudio-is/css-engine";
import { getFontFaces } from "@webstudio-is/fonts";
import type { Assets, FontAsset } from "./schema/assets";
import type { Instance, Instances } from "./schema/instances";
import type { Props } from "./schema/props";
import type { Breakpoints } from "./schema/breakpoints";
import { getStyleDeclKey, type StyleDecl, type Styles } from "./schema/styles";
import type { StyleSourceSelections } from "./schema/style-source-selections";
import type { StyleSources } from "./schema/style-sources";
import type { WsComponentMeta } from "./schema/component-meta";
import { createScope } from "./scope";
import {
  getHtmlTagsFromProps,
  getHtmlTagFromInstance,
  parseComponentName,
  ROOT_INSTANCE_ID,
} from "./instances-utils";
import { descendantComponent, rootComponent } from "./core-metas";

export type RenderableKeyframesStyleDecl = StyleDecl & {
  property: KeyframesProperty;
  value: KeyframesValue;
};

export const isRenderableKeyframesDecl = (
  styleDecl: StyleDecl,
  allowGlobalNames: boolean
): styleDecl is RenderableKeyframesStyleDecl => {
  if (
    isKeyframesProperty(styleDecl.property) === false ||
    styleDecl.value.type !== "keyframes" ||
    styleDecl.value.hidden === true ||
    isStatelessKeyframesState(styleDecl.state) === false
  ) {
    return false;
  }
  return isAllowedKeyframesScope(
    getKeyframesName(styleDecl.property),
    allowGlobalNames
  );
};

export const addKeyframesRules = ({
  sheet,
  styles,
  rootStyleSourceOrder,
}: {
  sheet: StyleSheetRegular;
  styles: Iterable<StyleDecl>;
  rootStyleSourceOrder: readonly string[];
}): string[] => {
  const rootStyleSourceIds = new Set(rootStyleSourceOrder);
  const rootKeyframesBySourceId = new Map<
    string,
    RenderableKeyframesStyleDecl[]
  >();
  const addedKeys: string[] = [];

  for (const styleDecl of styles) {
    const isRootSource = rootStyleSourceIds.has(styleDecl.styleSourceId);
    if (isRenderableKeyframesDecl(styleDecl, isRootSource) === false) {
      continue;
    }
    if (isRootSource) {
      let list = rootKeyframesBySourceId.get(styleDecl.styleSourceId);
      if (list === undefined) {
        list = [];
        rootKeyframesBySourceId.set(styleDecl.styleSourceId, list);
      }
      list.push(styleDecl);
    } else {
      const key = getStyleDeclKey(styleDecl);
      sheet.setKeyframesRule(
        key,
        getKeyframesName(styleDecl.property),
        styleDecl.value,
        styleDecl.breakpointId
      );
      addedKeys.push(key);
    }
  }

  for (const styleSourceId of rootStyleSourceOrder) {
    for (const styleDecl of rootKeyframesBySourceId.get(styleSourceId) ?? []) {
      const key = getStyleDeclKey(styleDecl);
      sheet.setKeyframesRule(
        key,
        getKeyframesName(styleDecl.property),
        styleDecl.value,
        styleDecl.breakpointId
      );
      addedKeys.push(key);
    }
  }

  return addedKeys;
};

export const addFontRules = ({
  sheet,
  assets,
  assetBaseUrl,
}: {
  sheet: StyleSheetRegular;
  assets: Assets;
  assetBaseUrl: string;
}) => {
  const fontAssets: FontAsset[] = [];
  for (const asset of assets.values()) {
    if (asset.type === "font") {
      fontAssets.push(asset);
    }
  }
  const fontFaces = getFontFaces(fontAssets, { assetBaseUrl });
  for (const fontFace of fontFaces) {
    sheet.addFontFaceRule(fontFace);
  }
};

export type CssConfig = {
  assets: Assets;
  instances: Instances;
  props: Props;
  breakpoints: Breakpoints;
  styles: Styles;
  styleSources: StyleSources;
  styleSourceSelections: StyleSourceSelections;
  componentMetas: Map<string, WsComponentMeta>;
  assetBaseUrl: string;
  atomic: boolean;
};

export const createImageValueTransformer =
  (
    assets: Assets,
    { assetBaseUrl }: { assetBaseUrl: string }
  ): TransformValue =>
  (styleValue) => {
    if (styleValue.type === "image" && styleValue.value.type === "asset") {
      const asset = assets.get(styleValue.value.value);
      if (asset === undefined) {
        return { type: "keyword", value: "none" };
      }

      // @todo reuse image loaders and generate image-set
      const url = `${assetBaseUrl}${asset.name}`;

      return {
        type: "image",
        value: {
          type: "url",
          url,
        },
        hidden: styleValue.hidden,
      };
    }
  };

const normalizeClassName = (name: string) => kebabCase(name);

export const generateCss = ({
  assets,
  instances,
  props,
  breakpoints,
  styles,
  styleSources,
  styleSourceSelections,
  componentMetas,
  assetBaseUrl,
  atomic,
}: CssConfig) => {
  const fontSheet = createRegularStyleSheet({ name: "ssr" });
  const presetSheet = createRegularStyleSheet({ name: "ssr" });
  const tagStyleSheet = createRegularStyleSheet({ name: "ssr" });
  const userSheet = createRegularStyleSheet({ name: "ssr" });

  addFontRules({ sheet: fontSheet, assets, assetBaseUrl });
  presetSheet.addMediaRule("presets");
  const presetClasses = new Map<Instance["component"], string>();
  const scope = createScope([], normalizeClassName, "-");

  const tagsByComponent = new Map<Instance["component"], Set<string>>();
  tagsByComponent.set(rootComponent, new Set(["html"]));
  const htmlTagsByInstanceId = getHtmlTagsFromProps(props);
  for (const instance of instances.values()) {
    let componentTags = tagsByComponent.get(instance.component);
    if (componentTags === undefined) {
      componentTags = new Set();
      tagsByComponent.set(instance.component, componentTags);
    }
    const tag = getHtmlTagFromInstance({
      instance,
      metas: componentMetas,
      props,
      htmlTagsByInstanceId,
    });
    if (tag) {
      componentTags.add(tag);
    }
  }

  for (const [component, meta] of componentMetas) {
    const componentTags = tagsByComponent.get(component);
    const [_namespace, componentName] = parseComponentName(component);
    const className = `w-${scope.getName(component, meta.label ?? componentName)}`;
    const presetStyle = Object.entries(meta.presetStyle ?? {});
    if (presetStyle.length > 0) {
      // add preset class only when at least one style is defined
      presetClasses.set(component, className);
    }
    for (const [tag, styles] of presetStyle) {
      // ignore unused tags
      if (!componentTags?.has(tag)) {
        continue;
      }
      const selector =
        component === rootComponent ? ":root" : `${tag}.${className}`;
      const rule = presetSheet.addNestingRule(selector);
      for (const declaration of styles) {
        rule.setDeclaration({
          breakpoint: "presets",
          selector: declaration.state ?? "",
          property: declaration.property,
          value: declaration.value,
        });
      }
    }
  }

  for (const breakpoint of breakpoints.values()) {
    tagStyleSheet.addMediaRule(breakpoint.id, breakpoint);
    userSheet.addMediaRule(breakpoint.id, breakpoint);
  }

  const imageValueTransformer = createImageValueTransformer(assets, {
    assetBaseUrl,
  });
  userSheet.setTransformer(imageValueTransformer);
  tagStyleSheet.setTransformer(imageValueTransformer);

  const usedStyleSourceIds = new Set<string>();
  const rootStyleSourceOrder =
    styleSourceSelections.get(ROOT_INSTANCE_ID)?.values ?? [];
  for (const source of styleSources.values()) {
    if (source.type === "tag") {
      usedStyleSourceIds.add(source.id);
    }
  }
  for (const selection of styleSourceSelections.values()) {
    if (
      selection.instanceId === ROOT_INSTANCE_ID ||
      instances.has(selection.instanceId)
    ) {
      for (const styleSourceId of selection.values) {
        usedStyleSourceIds.add(styleSourceId);
      }
    }
  }

  const userKeyframes: StyleDecl[] = [];
  for (const styleDecl of styles.values()) {
    const styleSource = styleSources.get(styleDecl.styleSourceId);
    const isTagStyleSource = styleSource?.type === "tag";
    const sheet = isTagStyleSource ? tagStyleSheet : userSheet;
    if (isKeyframesProperty(styleDecl.property)) {
      if (usedStyleSourceIds.has(styleDecl.styleSourceId)) {
        if (isTagStyleSource) {
          if (isRenderableKeyframesDecl(styleDecl, false)) {
            tagStyleSheet.setKeyframesRule(
              getStyleDeclKey(styleDecl),
              getKeyframesName(styleDecl.property),
              styleDecl.value,
              styleDecl.breakpointId
            );
          }
        } else {
          userKeyframes.push(styleDecl);
        }
      }
      continue;
    }
    const rule = sheet.addMixinRule(styleDecl.styleSourceId);
    rule.setDeclaration({
      breakpoint: styleDecl.breakpointId,
      selector: styleDecl.state ?? "",
      property: styleDecl.property,
      value: styleDecl.value,
    });
  }
  addKeyframesRules({
    sheet: userSheet,
    styles: userKeyframes,
    rootStyleSourceOrder,
  });

  for (const source of styleSources.values()) {
    if (source.type === "tag") {
      const rule = tagStyleSheet.addNestingRule(source.tag);
      rule.applyMixins([source.id]);
    }
  }

  const classes = new Map<Instance["id"], string[]>();
  const parentIdByInstanceId = new Map<Instance["id"], Instance["id"]>();
  for (const instance of instances.values()) {
    const presetClass = presetClasses.get(instance.component);
    if (presetClass) {
      classes.set(instance.id, [presetClass]);
    }
    for (const child of instance.children) {
      if (child.type === "id") {
        parentIdByInstanceId.set(child.value, instance.id);
      }
    }
  }

  const descendantSelectorByInstanceId = new Map<Instance["id"], string>();
  for (const prop of props.values()) {
    if (prop.name === "selector" && prop.type === "string") {
      descendantSelectorByInstanceId.set(prop.instanceId, prop.value);
    }
  }

  const instanceByRule = new Map<NestingRule, Instance["id"]>();
  for (const selection of styleSourceSelections.values()) {
    let { instanceId } = selection;
    const { values } = selection;
    // special case for :root styles
    if (instanceId === ROOT_INSTANCE_ID) {
      const rule = userSheet.addNestingRule(`:root`);
      rule.applyMixins(values);
      // avoid storing in instanceByRule to prevent conversion into atomic styles
      continue;
    }
    let descendantSuffix = "";
    // render selector component as descendant selector
    const instance = instances.get(instanceId);
    if (instance === undefined) {
      continue;
    }
    if (instance.component === descendantComponent) {
      const parentId = parentIdByInstanceId.get(instanceId);
      const descendantSelector = descendantSelectorByInstanceId.get(instanceId);
      if (parentId && descendantSelector) {
        descendantSuffix = descendantSelector;
        instanceId = parentId;
      }
    }
    const meta = componentMetas.get(instance.component);
    const [_namespace, shortName] = parseComponentName(instance.component);
    const baseName = instance.label ?? meta?.label ?? shortName;
    const className = `w-${scope.getName(instanceId, baseName)}`;
    if (atomic === false) {
      let classList = classes.get(instanceId);
      if (classList === undefined) {
        classList = [];
        classes.set(instanceId, classList);
      }
      classList.push(className);
    }
    const rule = userSheet.addNestingRule(`.${className}`, descendantSuffix);
    rule.applyMixins(values);
    instanceByRule.set(rule, instanceId);
  }

  const fontCss = fontSheet.cssText;
  // render presets inside of cascade layer to let user completely override all properties
  // user agent (browser) styles work in the same way
  // for example a { color: black } overrides a:visited as well
  // @todo figure out proper API to work with layers when more use cases are known
  const presetCss = presetSheet.cssText.replaceAll(
    "@media all ",
    "@layer presets "
  );
  const tagStyleCss = tagStyleSheet.cssText;
  const tagStyleCssPrefix = tagStyleCss ? `${tagStyleCss}\n` : "";

  if (atomic) {
    const { cssText } = generateAtomic(userSheet, {
      getKey: (rule) => instanceByRule.get(rule),
      transformValue: imageValueTransformer,
      classes,
    });
    return {
      cssText: `${fontCss}${presetCss}\n${tagStyleCssPrefix}${cssText}`,
      classes,
    };
  }
  return {
    cssText: `${fontCss}${presetCss}\n${tagStyleCssPrefix}${userSheet.cssText}`,
    classes,
  };
};
