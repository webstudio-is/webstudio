import { kebabCase } from "change-case";
import {
  createRegularStyleSheet,
  generateAtomic,
  getKeyframesName,
  isAnimationProperty,
  isKeyframesProperty,
  isStatelessKeyframesState,
  isValidKeyframesName,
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
import {
  buildReducedMotionIndex,
  getInstanceReducedMotionStates,
  getTagReducedMotionStates,
  REDUCED_MOTION_MEDIA_CONDITION,
} from "./reduced-motion";

const REDUCED_MOTION_BREAKPOINT_ID = "__ws_reduced_motion__";
const ANIMATION_NONE_VALUE = { type: "keyword", value: "none" } as const;

type RenderableKeyframesStyleDecl = StyleDecl & {
  property: KeyframesProperty;
  value: KeyframesValue;
};

const isRenderableKeyframesDecl = (
  styleDecl: StyleDecl
): styleDecl is RenderableKeyframesStyleDecl =>
  isKeyframesProperty(styleDecl.property) &&
  styleDecl.value.type === "keyframes" &&
  styleDecl.value.hidden !== true &&
  isStatelessKeyframesState(styleDecl.state) &&
  isValidKeyframesName(getKeyframesName(styleDecl.property));

export const addKeyframesRules = ({
  sheet,
  styles,
  rootStyleSourceOrder,
}: {
  sheet: StyleSheetRegular;
  styles: Iterable<StyleDecl>;
  rootStyleSourceOrder: readonly string[];
}): void => {
  const rootStyleSourceIds = new Set(rootStyleSourceOrder);
  const rootKeyframesBySourceId = new Map<
    string,
    RenderableKeyframesStyleDecl[]
  >();

  for (const styleDecl of styles) {
    if (
      rootStyleSourceIds.has(styleDecl.styleSourceId) === false ||
      isRenderableKeyframesDecl(styleDecl) === false
    ) {
      continue;
    }
    let list = rootKeyframesBySourceId.get(styleDecl.styleSourceId);
    if (list === undefined) {
      list = [];
      rootKeyframesBySourceId.set(styleDecl.styleSourceId, list);
    }
    list.push(styleDecl);
  }

  for (const styleSourceId of rootStyleSourceOrder) {
    for (const styleDecl of rootKeyframesBySourceId.get(styleSourceId) ?? []) {
      sheet.setKeyframesRule(
        getStyleDeclKey(styleDecl),
        getKeyframesName(styleDecl.property),
        styleDecl.value,
        styleDecl.breakpointId
      );
    }
  }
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
  const tagReducedMotionSheet = createRegularStyleSheet({ name: "ssr" });
  const tagExplicitReducedMotionSheet = createRegularStyleSheet({
    name: "ssr",
  });
  const userSheet = createRegularStyleSheet({ name: "ssr" });
  const userReducedMotionSheet = createRegularStyleSheet({ name: "ssr" });
  const userExplicitReducedMotionSheet = createRegularStyleSheet({
    name: "ssr",
  });

  tagReducedMotionSheet.addMediaRule(REDUCED_MOTION_BREAKPOINT_ID, {
    condition: REDUCED_MOTION_MEDIA_CONDITION,
  });
  userReducedMotionSheet.addMediaRule(REDUCED_MOTION_BREAKPOINT_ID, {
    condition: REDUCED_MOTION_MEDIA_CONDITION,
  });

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

  const reducedMotionIndex = buildReducedMotionIndex({
    breakpoints: breakpoints.values(),
    styles: styles.values(),
    styleSources: styleSources.values(),
    styleSourceSelections: styleSourceSelections.values(),
  });

  // Add every breakpoint to the main sheets so non-animation properties follow
  // established compareMedia precedence (base < condition < width-based),
  // matching Style Panel and Canvas inflator. Only animation properties and
  // @keyframes on pure reduced-motion breakpoints are deferred to the late
  // explicit sheets after automatic `animation-name: none`.
  for (const breakpoint of breakpoints.values()) {
    tagStyleSheet.addMediaRule(breakpoint.id, breakpoint);
    userSheet.addMediaRule(breakpoint.id, breakpoint);
    if (reducedMotionIndex.pureReducedMotionBreakpointIds.has(breakpoint.id)) {
      tagExplicitReducedMotionSheet.addMediaRule(breakpoint.id, breakpoint);
      userExplicitReducedMotionSheet.addMediaRule(breakpoint.id, breakpoint);
    }
  }

  const imageValueTransformer = createImageValueTransformer(assets, {
    assetBaseUrl,
  });
  userSheet.setTransformer(imageValueTransformer);
  userExplicitReducedMotionSheet.setTransformer(imageValueTransformer);
  tagStyleSheet.setTransformer(imageValueTransformer);
  tagExplicitReducedMotionSheet.setTransformer(imageValueTransformer);

  const rootLocalStyleSourceOrder = (
    styleSourceSelections.get(ROOT_INSTANCE_ID)?.values ?? []
  ).filter(
    (styleSourceId) => styleSources.get(styleSourceId)?.type === "local"
  );
  const rootLocalStyleSourceIds = new Set(rootLocalStyleSourceOrder);

  const rootKeyframes: StyleDecl[] = [];
  const rootExplicitReducedMotionKeyframes: StyleDecl[] = [];
  for (const styleDecl of styles.values()) {
    const styleSource = styleSources.get(styleDecl.styleSourceId);
    const isTagStyleSource = styleSource?.type === "tag";
    const isPureReducedMotionBreakpoint =
      reducedMotionIndex.pureReducedMotionBreakpointIds.has(
        styleDecl.breakpointId
      );
    if (
      isKeyframesProperty(styleDecl.property) ||
      styleDecl.value.type === "keyframes"
    ) {
      if (
        isKeyframesProperty(styleDecl.property) &&
        rootLocalStyleSourceIds.has(styleDecl.styleSourceId)
      ) {
        if (isPureReducedMotionBreakpoint) {
          rootExplicitReducedMotionKeyframes.push(styleDecl);
        } else {
          rootKeyframes.push(styleDecl);
        }
      }
      continue;
    }
    const isExplicitReducedMotion =
      isPureReducedMotionBreakpoint && isAnimationProperty(styleDecl.property);
    const sheet = isTagStyleSource
      ? isExplicitReducedMotion
        ? tagExplicitReducedMotionSheet
        : tagStyleSheet
      : isExplicitReducedMotion
        ? userExplicitReducedMotionSheet
        : userSheet;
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
    styles: rootKeyframes,
    rootStyleSourceOrder: rootLocalStyleSourceOrder,
  });
  addKeyframesRules({
    sheet: userExplicitReducedMotionSheet,
    styles: rootExplicitReducedMotionKeyframes,
    rootStyleSourceOrder: rootLocalStyleSourceOrder,
  });

  for (const source of styleSources.values()) {
    if (source.type === "tag") {
      const rule = tagStyleSheet.addNestingRule(source.tag);
      rule.applyMixins([source.id]);
      const explicitRule = tagExplicitReducedMotionSheet.addNestingRule(
        source.tag
      );
      explicitRule.applyMixins([source.id]);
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
  const reducedMotionInstanceByRule = new Map<NestingRule, Instance["id"]>();
  const explicitReducedMotionInstanceByRule = new Map<
    NestingRule,
    Instance["id"]
  >();
  for (const selection of styleSourceSelections.values()) {
    let { instanceId } = selection;
    const { values } = selection;
    // special case for :root styles
    if (instanceId === ROOT_INSTANCE_ID) {
      const rule = userSheet.addNestingRule(`:root`);
      rule.applyMixins(values);
      const explicitRule =
        userExplicitReducedMotionSheet.addNestingRule(`:root`);
      explicitRule.applyMixins(values);
      const rootReducedMotionStates = getInstanceReducedMotionStates({
        index: reducedMotionIndex,
        styleSourceIds: values,
      });
      if (rootReducedMotionStates.length > 0) {
        const reducedMotionRule =
          userReducedMotionSheet.addNestingRule(`:root`);
        for (const state of rootReducedMotionStates) {
          reducedMotionRule.setDeclaration({
            breakpoint: REDUCED_MOTION_BREAKPOINT_ID,
            selector: state,
            property: "animation-name",
            value: ANIMATION_NONE_VALUE,
          });
        }
      }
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
    const explicitRule = userExplicitReducedMotionSheet.addNestingRule(
      `.${className}`,
      descendantSuffix
    );
    explicitRule.applyMixins(values);
    explicitReducedMotionInstanceByRule.set(explicitRule, instanceId);

    const reducedMotionStates = getInstanceReducedMotionStates({
      index: reducedMotionIndex,
      styleSourceIds: values,
    });
    if (reducedMotionStates.length > 0) {
      const reducedMotionRule = userReducedMotionSheet.addNestingRule(
        `.${className}`,
        descendantSuffix
      );
      for (const state of reducedMotionStates) {
        reducedMotionRule.setDeclaration({
          breakpoint: REDUCED_MOTION_BREAKPOINT_ID,
          selector: state,
          property: "animation-name",
          value: ANIMATION_NONE_VALUE,
        });
      }
      reducedMotionInstanceByRule.set(reducedMotionRule, instanceId);
    }
  }

  for (const source of styleSources.values()) {
    if (source.type !== "tag") {
      continue;
    }
    const reducedMotionStates = getTagReducedMotionStates(
      reducedMotionIndex,
      source.id
    );
    if (reducedMotionStates.length > 0) {
      const tagRule = tagReducedMotionSheet.addNestingRule(source.tag);
      for (const state of reducedMotionStates) {
        tagRule.setDeclaration({
          breakpoint: REDUCED_MOTION_BREAKPOINT_ID,
          selector: state,
          property: "animation-name",
          value: ANIMATION_NONE_VALUE,
        });
      }
    }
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
  const tagReducedMotionCss = tagReducedMotionSheet.cssText;
  const tagExplicitReducedMotionCss = tagExplicitReducedMotionSheet.cssText;
  const combinedTagStyleCss = [
    tagStyleCss,
    tagReducedMotionCss,
    tagExplicitReducedMotionCss,
  ]
    .filter(Boolean)
    .join("\n");
  const tagStyleCssPrefix = combinedTagStyleCss
    ? `${combinedTagStyleCss}\n`
    : "";

  if (atomic) {
    const { cssText } = generateAtomic(userSheet, {
      getKey: (rule) => instanceByRule.get(rule),
      transformValue: imageValueTransformer,
      classes,
    });
    const { cssText: userReducedMotionCss } = generateAtomic(
      userReducedMotionSheet,
      {
        getKey: (rule) => reducedMotionInstanceByRule.get(rule),
        transformValue: imageValueTransformer,
        classes,
      }
    );
    const { cssText: userExplicitReducedMotionCss } = generateAtomic(
      userExplicitReducedMotionSheet,
      {
        getKey: (rule) => explicitReducedMotionInstanceByRule.get(rule),
        transformValue: imageValueTransformer,
        classes,
      }
    );
    const combinedUserCss = [
      cssText,
      userReducedMotionCss,
      userExplicitReducedMotionCss,
    ]
      .filter(Boolean)
      .join("\n");
    return {
      cssText: `${fontCss}${presetCss}\n${tagStyleCssPrefix}${combinedUserCss}`,
      classes,
    };
  }
  const combinedUserCss = [
    userSheet.cssText,
    userReducedMotionSheet.cssText,
    userExplicitReducedMotionSheet.cssText,
  ]
    .filter(Boolean)
    .join("\n");
  return {
    cssText: `${fontCss}${presetCss}\n${tagStyleCssPrefix}${combinedUserCss}`,
    classes,
  };
};
