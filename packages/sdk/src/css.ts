import { kebabCase } from "change-case";
import {
  compareMedia,
  createRegularStyleSheet,
  evaluateReducedMotionMediaCondition,
  formatMediaRuleQuery,
  generateAtomic,
  getKeyframesName,
  resolveKeyframeStops,
  isKeyframesProperty,
  isStatelessKeyframesState,
  isValidKeyframesName,
  orderReducedMotionBreakpoints,
  toValue,
  type KeyframesProperty,
  type KeyframesValue,
  type NestingRule,
  type StyleSheetRegular,
  type StyleValue,
  type TransformValue,
} from "@webstudio-is/css-engine";
import { getFontFaces } from "@webstudio-is/fonts";
import type {
  AnimationKeyframe,
  GlobalKeyframesMap,
} from "./schema/animation-schema";
import type { Assets, FontAsset } from "./schema/assets";
import type { Instance, Instances } from "./schema/instances";
import type { Props } from "./schema/props";
import type { Breakpoint, Breakpoints } from "./schema/breakpoints";
import { getStyleDeclKey, type StyleDecl, type Styles } from "./schema/styles";
import {
  getThemeAttributeSelector,
  type StyleManagerData,
} from "./schema/style-manager";
import { isSafeThemeAttributeValue } from "./theme-runtime";
import type {
  StyleSourceSelection,
  StyleSourceSelections,
} from "./schema/style-source-selections";
import type { StyleSource, StyleSources } from "./schema/style-sources";
import type { RuntimeBreakpoint } from "./runtime";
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
  addReducedMotionNoneRule,
  buildReducedMotionIndex,
  getInstanceReducedMotionStates,
  isExplicitReducedMotionStyleDecl,
  REDUCED_MOTION_BREAKPOINT_ID,
  REDUCED_MOTION_MEDIA_CONDITION,
} from "./reduced-motion";

export const getRootLocalStyleSourceIds = ({
  styleSources,
  styleSourceSelections,
}: {
  styleSources: ReadonlyMap<StyleSource["id"], Pick<StyleSource, "type">>;
  styleSourceSelections: ReadonlyMap<
    StyleSourceSelection["instanceId"],
    Pick<StyleSourceSelection, "values">
  >;
}): StyleSource["id"][] =>
  (styleSourceSelections.get(ROOT_INSTANCE_ID)?.values ?? []).filter(
    (id) => styleSources.get(id)?.type === "local"
  );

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

const collectRootKeyframesInOrder = ({
  styles,
  rootStyleSourceOrder,
  breakpoints,
}: {
  styles: Iterable<StyleDecl>;
  rootStyleSourceOrder: readonly string[];
  breakpoints?: ReadonlyMap<string, unknown>;
}): RenderableKeyframesStyleDecl[] => {
  if (rootStyleSourceOrder.length === 0) {
    return [];
  }
  const rootStyleSourceIds = new Set(rootStyleSourceOrder);
  const rootKeyframesBySourceId = new Map<
    string,
    RenderableKeyframesStyleDecl[]
  >();

  for (const styleDecl of styles) {
    if (
      rootStyleSourceIds.has(styleDecl.styleSourceId) === false ||
      (breakpoints !== undefined &&
        breakpoints.has(styleDecl.breakpointId) === false) ||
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

  const ordered: RenderableKeyframesStyleDecl[] = [];
  for (const styleSourceId of rootStyleSourceOrder) {
    const list = rootKeyframesBySourceId.get(styleSourceId);
    if (list !== undefined) {
      ordered.push(...list);
    }
  }
  return ordered;
};

export const addKeyframesRules = ({
  sheet,
  styles,
  rootStyleSourceOrder,
}: {
  sheet: StyleSheetRegular;
  styles: Iterable<StyleDecl>;
  rootStyleSourceOrder: readonly string[];
}): void => {
  for (const styleDecl of collectRootKeyframesInOrder({
    styles,
    rootStyleSourceOrder,
  })) {
    sheet.setKeyframesRule(
      getStyleDeclKey(styleDecl),
      getKeyframesName(styleDecl.property),
      styleDecl.value,
      styleDecl.breakpointId
    );
  }
};

export const convertKeyframesValueToAnimationKeyframes = (
  value: KeyframesValue,
  transformValue?: TransformValue
): AnimationKeyframe[] => {
  const stops = resolveKeyframeStops(value.value).sort(
    (a, b) => a.offset - b.offset
  );
  return stops.map(({ offset, declarations }, index) => {
    const styles: Record<string, StyleValue> = {};
    let easing: string | undefined;
    for (const [hyphenated, styleVal] of declarations) {
      if (hyphenated === "animation-timing-function") {
        if (index < stops.length - 1) {
          const serialized = toValue(styleVal).trim();
          if (serialized.length > 0) {
            easing = serialized;
          }
        }
        continue;
      }
      styles[hyphenated] = styleVal;
      if (transformValue) {
        // Keep typed values unless an asset (possibly nested) needs resolving.
        let transformed = false;
        const css = toValue(styleVal, (item) => {
          const next = transformValue(item);
          transformed ||= next !== undefined;
          return next;
        });
        if (transformed) {
          styles[hyphenated] = { type: "unparsed", value: css };
        }
      }
    }
    return {
      offset,
      ...(easing !== undefined ? { easing } : {}),
      styles,
    };
  });
};

export const collectGlobalRootAnimationKeyframes = ({
  styles,
  transformValue,
  styleSources,
  styleSourceSelections,
  breakpoints,
}: {
  styles: Iterable<StyleDecl>;
  transformValue?: TransformValue;
  styleSources: ReadonlyMap<StyleSource["id"], Pick<StyleSource, "type">>;
  styleSourceSelections: ReadonlyMap<
    StyleSourceSelection["instanceId"],
    Pick<StyleSourceSelection, "values">
  >;
  breakpoints: ReadonlyMap<
    Breakpoint["id"],
    Pick<Breakpoint, "id" | "minWidth" | "maxWidth" | "condition">
  >;
}): GlobalKeyframesMap => {
  const rootStyleSourceOrder = getRootLocalStyleSourceIds({
    styleSources,
    styleSourceSelections,
  });
  const orderedDecls = collectRootKeyframesInOrder({
    styles,
    rootStyleSourceOrder,
    breakpoints,
  });
  if (orderedDecls.length === 0) {
    return {};
  }
  // Later root local style sources override earlier ones at the same
  // (name, breakpointId), matching addKeyframesRules emission order.
  const byNameAndBreakpoint = new Map<
    string,
    Map<string, AnimationKeyframe[]>
  >();
  for (const styleDecl of orderedDecls) {
    const name = getKeyframesName(styleDecl.property);
    let byBreakpoint = byNameAndBreakpoint.get(name);
    if (byBreakpoint === undefined) {
      byBreakpoint = new Map();
      byNameAndBreakpoint.set(name, byBreakpoint);
    }
    byBreakpoint.set(
      styleDecl.breakpointId,
      convertKeyframesValueToAnimationKeyframes(styleDecl.value, transformValue)
    );
  }
  const sortedBreakpointIds = orderReducedMotionBreakpoints(
    Array.from(breakpoints.values()).sort(compareMedia)
  ).map((breakpoint) => breakpoint.id);
  const result: Record<
    string,
    Array<readonly [breakpointId: string, keyframes: AnimationKeyframe[]]>
  > = Object.create(null);
  for (const [name, byBreakpoint] of byNameAndBreakpoint) {
    const entries: Array<
      readonly [breakpointId: string, keyframes: AnimationKeyframe[]]
    > = [];
    for (const breakpointId of sortedBreakpointIds) {
      const keyframes = byBreakpoint.get(breakpointId);
      if (keyframes !== undefined) {
        entries.push([breakpointId, keyframes]);
      }
    }
    if (entries.length > 0) {
      result[name] = entries;
    }
  }
  return result;
};

export const toRuntimeBreakpoints = (
  breakpoints: Iterable<RuntimeBreakpoint>
): RuntimeBreakpoint[] =>
  orderReducedMotionBreakpoints(Array.from(breakpoints).sort(compareMedia)).map(
    (breakpoint) => {
      const { kind } = evaluateReducedMotionMediaCondition(
        breakpoint.condition
      );
      const reducedMotion =
        kind === "reduce-unconditional"
          ? "unconditional"
          : kind === "reduce-conditional"
            ? "conditional"
            : undefined;
      return {
        id: breakpoint.id,
        ...(breakpoint.minWidth !== undefined
          ? { minWidth: breakpoint.minWidth }
          : {}),
        ...(breakpoint.maxWidth !== undefined
          ? { maxWidth: breakpoint.maxWidth }
          : {}),
        ...(breakpoint.condition !== undefined
          ? { condition: formatMediaRuleQuery(breakpoint.condition) }
          : {}),
        ...(reducedMotion !== undefined ? { reducedMotion } : {}),
      };
    }
  );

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
  styleManager?: StyleManagerData;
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
  styleManager,
  componentMetas,
  assetBaseUrl,
  atomic,
}: CssConfig) => {
  const fontSheet = createRegularStyleSheet({ name: "ssr" });
  const presetSheet = createRegularStyleSheet({ name: "ssr" });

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

  const imageValueTransformer = createImageValueTransformer(assets, {
    assetBaseUrl,
  });
  const classes = new Map<Instance["id"], string[]>();

  // Add every breakpoint to the main sheets so non-animation properties follow
  // established compareMedia precedence (base < condition < width-based),
  // matching Style Panel and Canvas inflator. Only animation properties and
  // @keyframes on pure reduced-motion breakpoints are deferred to the late
  // explicit sheets after automatic `animation-name: none`.
  const createSheetGroup = () => {
    const main = createRegularStyleSheet({ name: "ssr" });
    const reducedMotion = createRegularStyleSheet({ name: "ssr" });
    const explicitReducedMotion = createRegularStyleSheet({ name: "ssr" });
    const ruleTargets = {
      main: new Map<NestingRule, Instance["id"]>(),
      reducedMotion: new Map<NestingRule, Instance["id"]>(),
      explicitReducedMotion: new Map<NestingRule, Instance["id"]>(),
    };

    reducedMotion.addMediaRule(REDUCED_MOTION_BREAKPOINT_ID, {
      condition: REDUCED_MOTION_MEDIA_CONDITION,
    });
    for (const breakpoint of breakpoints.values()) {
      main.addMediaRule(breakpoint.id, breakpoint);
      if (
        reducedMotionIndex.pureReducedMotionBreakpointIds.has(breakpoint.id)
      ) {
        explicitReducedMotion.addMediaRule(breakpoint.id, breakpoint);
      }
    }
    main.setTransformer(imageValueTransformer);
    explicitReducedMotion.setTransformer(imageValueTransformer);

    const attach = (
      selector: string,
      values: string[],
      target?: { instanceId?: Instance["id"]; descendantSuffix?: string }
    ) => {
      const descendantSuffix = target?.descendantSuffix;
      const mainRule = main.addNestingRule(selector, descendantSuffix);
      mainRule.applyMixins(values);
      const explicitRule = explicitReducedMotion.addNestingRule(
        selector,
        descendantSuffix
      );
      explicitRule.applyMixins(values);
      const reducedMotionRule = addReducedMotionNoneRule(
        reducedMotion,
        selector,
        getInstanceReducedMotionStates({
          index: reducedMotionIndex,
          styleSourceIds: values,
        }),
        descendantSuffix
      );
      if (target?.instanceId !== undefined) {
        ruleTargets.main.set(mainRule, target.instanceId);
        ruleTargets.explicitReducedMotion.set(explicitRule, target.instanceId);
        if (reducedMotionRule !== undefined) {
          ruleTargets.reducedMotion.set(reducedMotionRule, target.instanceId);
        }
      }
    };

    const serialize = (useAtomic = false) =>
      (
        [
          [main, ruleTargets.main],
          [reducedMotion, ruleTargets.reducedMotion],
          [explicitReducedMotion, ruleTargets.explicitReducedMotion],
        ] as const
      )
        .map(([sheet, ruleToInstance]) =>
          useAtomic
            ? generateAtomic(sheet, {
                getKey: (rule) => ruleToInstance.get(rule),
                transformValue: imageValueTransformer,
                classes,
              }).cssText
            : sheet.cssText
        )
        .filter(Boolean)
        .join("\n");

    return { main, explicitReducedMotion, attach, serialize };
  };

  const tagGroup = createSheetGroup();
  const userGroup = createSheetGroup();

  const rootLocalStyleSourceOrder = getRootLocalStyleSourceIds({
    styleSources,
    styleSourceSelections,
  });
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
    const isExplicitReducedMotion = isExplicitReducedMotionStyleDecl(
      styleDecl,
      reducedMotionIndex.pureReducedMotionBreakpointIds
    );
    const group = isTagStyleSource ? tagGroup : userGroup;
    const sheet = isExplicitReducedMotion
      ? group.explicitReducedMotion
      : group.main;
    const rule = sheet.addMixinRule(styleDecl.styleSourceId);
    rule.setDeclaration({
      breakpoint: styleDecl.breakpointId,
      selector: styleDecl.state ?? "",
      property: styleDecl.property,
      value: styleDecl.value,
    });
  }
  addKeyframesRules({
    sheet: userGroup.main,
    styles: rootKeyframes,
    rootStyleSourceOrder: rootLocalStyleSourceOrder,
  });
  addKeyframesRules({
    sheet: userGroup.explicitReducedMotion,
    styles: rootExplicitReducedMotionKeyframes,
    rootStyleSourceOrder: rootLocalStyleSourceOrder,
  });

  for (const source of styleSources.values()) {
    if (source.type !== "tag") {
      continue;
    }
    tagGroup.attach(source.tag, [source.id]);
  }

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

  for (const selection of styleSourceSelections.values()) {
    if (selection.instanceId === ROOT_INSTANCE_ID) {
      userGroup.attach(`:root`, selection.values);
    }
  }

  for (const theme of styleManager?.themes ?? []) {
    const themeName = theme.name.trim();
    if (isSafeThemeAttributeValue(themeName) && theme.tokenIds.length > 0) {
      userGroup.attach(getThemeAttributeSelector(themeName), theme.tokenIds);
    }
  }

  for (const selection of styleSourceSelections.values()) {
    let { instanceId } = selection;
    const { values } = selection;
    if (instanceId === ROOT_INSTANCE_ID) {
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
    userGroup.attach(`.${className}`, values, {
      instanceId,
      descendantSuffix,
    });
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
  const combinedTagStyleCss = tagGroup.serialize();
  const tagStyleCssPrefix = combinedTagStyleCss
    ? `${combinedTagStyleCss}\n`
    : "";
  const combinedUserCss = userGroup.serialize(atomic);
  return {
    cssText: `${fontCss}${presetCss}\n${tagStyleCssPrefix}${combinedUserCss}`,
    classes,
  };
};
