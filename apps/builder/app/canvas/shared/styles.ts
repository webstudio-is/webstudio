import { useLayoutEffect } from "react";
import { computed } from "nanostores";
import { useStore } from "@nanostores/react";
import {
  type Instance,
  ROOT_INSTANCE_ID,
  createKeyframeScopeResolver,
  getHtmlTagFromInstance,
  getHtmlTagsFromProps,
  getStyleDeclKey,
  getTagFromStyleId,
  descendantComponent,
  rootComponent,
  type Breakpoint,
  type StyleDecl,
  type StyleSourceSelection,
  createImageValueTransformer,
  addFontRules,
  getTagStyleId,
} from "@webstudio-is/sdk";
import { inflatedAttribute, idAttribute } from "@webstudio-is/react-sdk";
import { INFLATE_PADDING } from "~/canvas/inflator";
import {
  getAnimationRewritableProperty,
  isPseudoElement,
  parseMediaCondition,
  rewriteAnimationStyleValue,
  validateSelector,
} from "@webstudio-is/css-data";
import {
  type StyleValue,
  type MediaRuleOptions,
  type StyleSheetRegular,
  type TransformValue,
  type VarValue,
  createRegularStyleSheet,
  getKeyframesCssVarName,
  getKeyframesName,
  getScopedKeyframesCssName,
  hyphenateProperty,
  isKeyframesProperty,
  toValue,
  toVarFallback,
} from "@webstudio-is/css-engine";
import {
  $registeredComponentMetas,
  $selectedBreakpoint,
  $selectedStyleState,
  $temporaryTagStyleId,
  assetBaseUrl,
} from "~/shared/nano-states";
import { $assets } from "~/shared/sync/data-stores";
import {
  $breakpoints,
  $instances,
  $props,
  $styleSourceSelections,
  $styleSources,
  $styles,
} from "~/shared/sync/data-stores";
import { setDifference } from "~/shared/shim";
import { $ephemeralStyles } from "../stores";
import { canvasApi } from "~/shared/canvas-api";
import {
  $selectedInstance,
  $selectedInstanceSelector,
  $selectedPage,
} from "~/shared/nano-states";
import {
  findAllNavigableTextInstanceSelectors,
  type InstanceSelector,
} from "@webstudio-is/project-build/runtime";
import { getAllElementsByInstanceSelector } from "~/shared/dom-utils";
import {
  $instanceTags,
  createComputedStyleDeclStore,
} from "~/builder/features/style-panel/shared/model";
import { cssVar, declareCssVar } from "@webstudio-is/design-system";

const userSheet = createRegularStyleSheet({ name: "user-styles" });
const stateSheet = createRegularStyleSheet({ name: "state-styles" });
const helpersSheet = createRegularStyleSheet({ name: "helpers" });
const fontsAndDefaultsSheet = createRegularStyleSheet({
  name: "fonts-and-defaults",
});
const presetSheet = createRegularStyleSheet({ name: "preset-styles" });
const tagStyleSheet = createRegularStyleSheet({ name: "tag-style-styles" });

/**
 * maintain order of rendered stylesheets
 * should be invoked before any subscription
 */
export const mountStyles = () => {
  fontsAndDefaultsSheet.render();
  presetSheet.render();
  tagStyleSheet.render();
  userSheet.render();
  stateSheet.render();
  helpersSheet.render();
};

export const editablePlaceholderAttribute = "data-ws-editable-placeholder";
// @todo replace with modern typed attr() when supported in all browsers
// see the second edge case
// https://developer.mozilla.org/en-US/docs/Web/CSS/attr#backwards_compatibility
export const editingPlaceholderVariable = declareCssVar(
  "--editing-placeholder"
);

const helperStylesShared = [
  // Display a placeholder text for elements that are editable but currently empty
  `:is([${editablePlaceholderAttribute}]):empty::before {
    content: attr(${editablePlaceholderAttribute});
    opacity: 0.3;
  }
  `,

  // Display a placeholder text for elements that are editing but empty (Lexical adds p>br children)
  `:is([${editablePlaceholderAttribute}])[contenteditable] > p:only-child:has(br:only-child) {
    position: relative;
    display: block;
    &:after {
      content: ${cssVar(editingPlaceholderVariable)};
      position: absolute;
      left: 0;
      right: 0;
      top: 0;
      /* Ensures placeholder text is visible even in narrow containers */
      min-width: 100px;
      opacity: 0.3;
    }
  }
  `,

  // Using :where allows to prevent increasing specificity, so that helper is overwritten by user styles.
  `[${idAttribute}]:where([${inflatedAttribute}]:not(body)) {
    outline: 1px dashed rgba(0,0,0,0.7);
    outline-offset: -1px;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.7);
  }`,
  // Has no width, will collapse
  // Ensure the TextEditor element doesn't uncollapse unintentionally:
  // 1. Some TextEditor elements might appear empty for a few cycles after creation. (depends on existance of initial child)
  // 2. If detected as empty, the collapsing algorithm could wrongly uncollapse them.
  // 3. We prevent this by excluding elements with `data-lexical-editor`.
  // 4. This rule is used here and not in collapsing detection because `data-lexical-editor` might not be set instantly.
  //    Mistakes in collapsing will be corrected in the next cycle.
  // Grid containers use track-level minmax() inflation (applied inline by
  // inflator.ts) instead of padding, so we skip padding for elements that
  // have inline grid-template-columns or grid-template-rows (i.e. grids).
  // Non-grid elements fall back to the default INFLATE_PADDING.
  `[${idAttribute}]:where(:not(body):not([data-lexical-editor]):not([style*="grid-template"])[${inflatedAttribute}="w"]) {
    padding-right: ${INFLATE_PADDING}px;
  }`,
  // Has no height, will collapse
  `[${idAttribute}]:where(:not(body):not([data-lexical-editor]):not([style*="grid-template"])[${inflatedAttribute}="h"]) {
    padding-top: ${INFLATE_PADDING}px;
  }`,
  // Has no width or height, will collapse
  `[${idAttribute}]:where(:not(body):not([data-lexical-editor]):not([style*="grid-template"])[${inflatedAttribute}="wh"]) {
    padding-right: ${INFLATE_PADDING}px;
    padding-top: ${INFLATE_PADDING}px;
  }`,
  `[${idAttribute}][contenteditable], [${idAttribute}]:focus {
    outline: 0;
  }`,
  `[${idAttribute}][contenteditable] {
    box-shadow: 0 0 0 4px rgb(36 150 255 / 20%)
  }`,
];

// Common user-select and cursor rules for canvas modes
const helperStylesUserSelect = [
  // When double clicking into an element to edit text, it should not select the word.
  `[${idAttribute}] {
    user-select: none;
    /* Safari */
    -webkit-user-select: none;
    cursor: default;
  }`,
  `[${idAttribute}][contenteditable] {
    /* Safari */
    cursor: initial;
  }`,
];

// Helper styles on for canvas in design mode
// - Only instances that would collapse without helper should receive helper
// - Helper is removed when any CSS property is changed on that instance that would prevent collapsing, so that helper is not needed
// - Helper doesn't show on the preview or publish
// - Helper goes away if an instance inserted as a child
// - There is no need to set padding-right or padding-bottom if you just need a small div with a defined or layout-based size, as soon as div is not collapsing, helper should not apply
// - Padding will be only added on the side that would collapse otherwise
//
// For example when I add a div, it is a block element, it grows automatically full width but has 0 height, in this case spacing helper with padidng-top: 50px should apply, so that it doesn't collapse.
// If user sets `height: 100px` or does anything that would give it a height - we remove the helper padding right away, so user can actually see the height they set
//
// In other words we prevent elements from collapsing when they have 0 height or width by making them non-zero on canvas, but then we remove those paddings as soon as element doesn't collapse.
const helperStyles = [...helperStylesUserSelect, ...helperStylesShared];

// Find all editable elements and set cursor text inside
const helperStylesContentEdit = [
  ...helperStylesUserSelect,
  ...helperStylesShared,
];

const subscribeDesignModeHelperStyles = () => {
  helpersSheet.setAttribute("media", "all");

  for (const style of helperStyles) {
    helpersSheet.addPlaintextRule(style);
  }
  helpersSheet.render();

  return () => {
    helpersSheet.clear();
    helpersSheet.render();
  };
};

/**
 * Compute CSS rules for editable elements in content edit mode.
 * Groups selectors into chunks to avoid overly long :is() selectors.
 */
const computeEditableCursorRules = (
  editableInstanceSelectors: InstanceSelector[]
) => {
  const rules: string[] = [];
  // 20 is arbitrary but keeps selector length reasonable
  const chunkSize = 20;
  for (let i = 0; i < editableInstanceSelectors.length; i += chunkSize) {
    const chunk = editableInstanceSelectors.slice(i, i + chunkSize);
    const selectors = chunk.map(
      (selector) => `[${idAttribute}="${selector[0]}"]`
    );
    rules.push(
      `:is(${selectors.join(", ")}), :is(${selectors.join(
        ", "
      )}) a { cursor: text; }`
    );
  }
  return rules;
};

const subscribeContentEditModeHelperStyles = () => {
  const renderHelperStyles = () => {
    helpersSheet.clear();
    helpersSheet.setAttribute("media", "all");

    for (const style of helperStylesContentEdit) {
      helpersSheet.addPlaintextRule(style);
    }

    // Show text cursor on all editable elements (including links and buttons)
    // to indicate they are editable in the content editor mode
    //
    // @todo Consider setting cursor: pointer on non-editable elements by default
    // to better distinguish clickable vs editable elements, needs more investigation
    const rootInstanceId = $selectedPage.get()?.rootInstanceId;
    if (rootInstanceId !== undefined) {
      const instances = $instances.get();

      const editableInstanceSelectors = findAllNavigableTextInstanceSelectors({
        instanceSelector: [rootInstanceId],
        instances,
        props: $props.get(),
        metas: $registeredComponentMetas.get(),
      });

      for (const rule of computeEditableCursorRules(
        editableInstanceSelectors
      )) {
        helpersSheet.addPlaintextRule(rule);
      }
    }

    helpersSheet.render();
  };

  renderHelperStyles();

  const requestIdleCallbackFn =
    globalThis.requestIdleCallback ?? requestAnimationFrame;
  const cancelIdleCallbackFn =
    globalThis.cancelIdleCallback ?? cancelAnimationFrame;

  let idleId: number;
  const renderHelperStylesIdle = () => {
    cancelIdleCallbackFn(idleId);
    idleId = requestIdleCallbackFn(renderHelperStyles);
  };

  const unsubscribeInstances = $instances.listen(renderHelperStylesIdle);
  const unsubscribeSelectedPage = $selectedPage.listen(renderHelperStylesIdle);

  return () => {
    unsubscribeInstances();
    unsubscribeSelectedPage();
    helpersSheet.clear();
    helpersSheet.render();
  };
};

// keep stable transformValue in store
// to preserve cache in css engine
const $transformValue = computed($assets, (assets) =>
  createImageValueTransformer(assets, {
    assetBaseUrl,
  })
);

const getEphemeralProperty = (
  styleDecl: Pick<StyleDecl, "styleSourceId" | "state" | "property">
) => {
  const { styleSourceId, state = "", property } = styleDecl;
  return `--${styleSourceId}-${state}-${property}`;
};

// wrap normal style value with var(--namespace, value) to support ephemeral styles updates
// between all token usages
const toVarValue = (
  styleDecl: StyleDecl,
  transformValue: TransformValue,
  fallback?: StyleValue
): VarValue => {
  return {
    type: "var",
    // var style value is relying on name without leading "--"
    // escape complex selectors in state like ":hover"
    // setProperty and removeProperty escape automatically
    value: CSS.escape(getEphemeralProperty(styleDecl).slice(2)),
    fallback: fallback
      ? toVarFallback(fallback, transformValue)
      : toVarFallback(styleDecl.value, transformValue),
  };
};

const computeDescendantSelectors = <
  P extends { instanceId: string; name: string; type: string; value?: unknown },
>(
  instances: Map<Instance["id"], Instance>,
  props: Map<string, P>
) => {
  const parentIdByInstanceId = new Map<Instance["id"], Instance["id"]>();
  const descendantInstanceIds: Instance["id"][] = [];
  for (const instance of instances.values()) {
    if (instance.component === descendantComponent) {
      descendantInstanceIds.push(instance.id);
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
      descendantSelectorByInstanceId.set(prop.instanceId, prop.value as string);
    }
  }
  const descendantSelectors = new Map<Instance["id"], string>();
  for (const instanceId of descendantInstanceIds) {
    const parentId = parentIdByInstanceId.get(instanceId);
    const selector = descendantSelectorByInstanceId.get(instanceId);
    if (parentId && selector) {
      descendantSelectors.set(
        instanceId,
        `[${idAttribute}="${parentId}"]${selector}`
      );
    }
  }
  return descendantSelectors;
};

const emptyKeyframeNames: ReadonlySet<string> = new Set();

const $allInstanceTags = computed(
  [$instances, $registeredComponentMetas, $props],
  (instances, metas, props) => {
    const htmlTagsByInstanceId = getHtmlTagsFromProps(props);
    const result = new Map<Instance["id"], string>();
    for (const instance of instances.values()) {
      const tag = getHtmlTagFromInstance({
        instance,
        metas,
        props,
        htmlTagsByInstanceId,
      });
      if (tag !== undefined) {
        result.set(instance.id, tag);
      }
    }
    return result;
  }
);

const createCanvasKeyframeScopeResolver = (styles: Iterable<StyleDecl>) => {
  const instanceTags = $allInstanceTags.get();
  return createKeyframeScopeResolver({
    instances: $instances.get(),
    breakpoints: $breakpoints.get(),
    styleSources: $styleSources.get(),
    styleSourceSelections: $styleSourceSelections.get(),
    styles,
    getInstanceTag: (instanceId) => instanceTags.get(instanceId),
  });
};

const getAnimationAwareStyleDecl = (
  styleDecl: StyleDecl,
  inScopeKeyframeNames: ReadonlySet<string>
): StyleDecl => {
  const rewritten = rewriteAnimationStyleValue(
    styleDecl.property,
    styleDecl.value,
    inScopeKeyframeNames
  );
  return rewritten === styleDecl.value
    ? styleDecl
    : { ...styleDecl, value: rewritten };
};

/**
 * Convert StyleDecl to declaration params for sheet operations.
 */
const toDeclarationParams = (styleDecl: StyleDecl) => ({
  breakpoint: styleDecl.breakpointId,
  selector: styleDecl.state ?? "",
  property: styleDecl.property,
});

/**
 * Compute added and deleted styles by comparing current styles with previous.
 * Returns new prevStylesSet to track for next diff.
 */
const computeStylesDiff = ({
  styles,
  transformValue,
  prevStylesSet,
  prevTransformValue,
}: {
  styles: Map<string, StyleDecl>;
  transformValue: TransformValue;
  prevStylesSet: Set<StyleDecl>;
  prevTransformValue: TransformValue | undefined;
}) => {
  // invalidate styles cache when assets are changed
  let effectivePrevStyles = prevStylesSet;
  if (prevTransformValue !== transformValue) {
    effectivePrevStyles = new Set();
  }
  const stylesSet = new Set(styles.values());
  const addedStyles = setDifference(stylesSet, effectivePrevStyles);
  const deletedStyles = setDifference(effectivePrevStyles, stylesSet);
  return { addedStyles, deletedStyles, nextPrevStylesSet: stylesSet };
};

/**
 * Convert instance ID to CSS selector.
 * ROOT_INSTANCE_ID maps to ":root", others to attribute selector.
 */
const getInstanceSelector = (instanceId: string) =>
  instanceId === ROOT_INSTANCE_ID
    ? ":root"
    : `[${idAttribute}="${instanceId}"]`;

/**
 * Convert component and tag to preset CSS selector.
 * rootComponent maps to :where(:root), others use :where() for low specificity.
 */
const getPresetStyleSelector = (component: string, tag: string) =>
  component === rootComponent
    ? ":where(:root)"
    : `${tag}:where([data-ws-component="${component}"])`;

const $descendantSelectors = computed(
  [$instances, $props],
  computeDescendantSelectors
);

/**
 * Transform breakpoint options to simulate condition-based breakpoints.
 * When a condition breakpoint is selected (e.g. prefers-color-scheme:dark),
 * breakpoints with the same feature+value render as base (always apply),
 * same feature but different value render as "not all" (never apply),
 * and all others are unchanged.
 */
const simulateConditionBreakpoints = ({
  breakpoints,
  selectedBreakpoint,
}: {
  breakpoints: Iterable<Breakpoint>;
  selectedBreakpoint: Breakpoint | undefined;
}): Map<string, MediaRuleOptions> => {
  const result = new Map<string, MediaRuleOptions>();
  const simulated = selectedBreakpoint?.condition
    ? parseMediaCondition(selectedBreakpoint.condition)
    : undefined;
  for (const breakpoint of breakpoints) {
    if (simulated && breakpoint.condition) {
      const parsed = parseMediaCondition(breakpoint.condition);
      if (parsed?.feature === simulated.feature) {
        const mediaType = parsed.value === simulated.value ? "all" : "not all";
        result.set(breakpoint.id, { mediaType });
        continue;
      }
    }
    result.set(breakpoint.id, breakpoint);
  }
  return result;
};

const shouldRenderInBackgroundTask = (
  visibilityState: DocumentVisibilityState | "prerender" | undefined
) => {
  return visibilityState !== undefined && visibilityState !== "visible";
};

/**
 * track new or deleted styles and style source selections items
 * and update style sheet accordingly
 */
export const subscribeStyles = () => {
  let renderJob:
    | undefined
    | {
        type: "raf";
        id: number;
      }
    | {
        type: "timeout";
        id: ReturnType<typeof setTimeout>;
      };

  const cancelScheduledRender = () => {
    if (renderJob === undefined) {
      return;
    }
    if (renderJob.type === "raf") {
      cancelAnimationFrame(renderJob.id);
    }
    if (renderJob.type === "timeout") {
      clearTimeout(renderJob.id);
    }
    renderJob = undefined;
  };

  const renderUserSheetInTheNextFrame = () => {
    cancelScheduledRender();
    const visibilityState =
      typeof document === "undefined" ? undefined : document.visibilityState;
    if (shouldRenderInBackgroundTask(visibilityState)) {
      // Background tabs throttle or pause requestAnimationFrame, which would
      // delay remote style updates until the window regains focus.
      renderJob = {
        type: "timeout",
        id: setTimeout(() => {
          renderJob = undefined;
          userSheet.setTransformer($transformValue.get());
          userSheet.render();
        }, 50),
      };
      return;
    }
    renderJob = {
      type: "raf",
      id: requestAnimationFrame(() => {
        renderJob = undefined;
        userSheet.setTransformer($transformValue.get());
        userSheet.render();
      }),
    };
  };

  const unsubscribeBreakpoints = computed(
    [$breakpoints, $selectedBreakpoint],
    (breakpoints, selectedBreakpoint) =>
      [breakpoints, selectedBreakpoint] as const
  ).subscribe(([breakpoints, selectedBreakpoint]) => {
    const mediaRules = simulateConditionBreakpoints({
      breakpoints: breakpoints.values(),
      selectedBreakpoint,
    });
    for (const [id, options] of mediaRules) {
      userSheet.addMediaRule(id, options);
    }
    renderUserSheetInTheNextFrame();
  });

  const unsubscribeTransformValue = $transformValue.subscribe(() => {
    renderUserSheetInTheNextFrame();
  });

  const unsubscribeTagStyles = computed(
    [
      $styleSources,
      $styles,
      $breakpoints,
      $selectedBreakpoint,
      $transformValue,
      $ephemeralStyles,
      $instances,
      $styleSourceSelections,
      $allInstanceTags,
    ],
    (
      styleSources,
      styles,
      breakpoints,
      selectedBreakpoint,
      transformValue,
      ephemeralStyles,
      instances,
      styleSourceSelections,
      instanceTags
    ) => ({
      styleSources,
      styles,
      breakpoints,
      selectedBreakpoint,
      transformValue,
      ephemeralStyles,
      instances,
      styleSourceSelections,
      instanceTags,
    })
  ).subscribe(
    ({
      styleSources,
      styles,
      breakpoints,
      selectedBreakpoint,
      transformValue,
      ephemeralStyles,
      instances,
      styleSourceSelections,
      instanceTags,
    }) => {
      tagStyleSheet.clear();
      tagStyleSheet.setTransformer(transformValue);
      const mediaRules = simulateConditionBreakpoints({
        breakpoints: breakpoints.values(),
        selectedBreakpoint,
      });
      for (const [id, options] of mediaRules) {
        tagStyleSheet.addMediaRule(id, options);
      }
      const tagStyles = new Map<string, string>();
      for (const source of styleSources.values()) {
        if (source.type === "tag") {
          tagStyles.set(source.id, source.tag);
          tagStyleSheet.addNestingRule(source.tag);
        }
      }
      const allStyles = [...styles.values(), ...ephemeralStyles];
      const keyframeScope = createKeyframeScopeResolver({
        instances,
        breakpoints,
        styleSources,
        styleSourceSelections,
        styles: allStyles,
        getInstanceTag: (instanceId) => instanceTags.get(instanceId),
      });
      for (const styleDecl of allStyles) {
        const tag =
          tagStyles.get(styleDecl.styleSourceId) ??
          (styleSources.has(styleDecl.styleSourceId)
            ? undefined
            : getTagFromStyleId(styleDecl.styleSourceId));
        if (tag === undefined) {
          continue;
        }
        if (
          isKeyframesProperty(styleDecl.property) &&
          styleDecl.value.type === "keyframes"
        ) {
          const name = getKeyframesName(styleDecl.property);
          const key = getStyleDeclKey(styleDecl);
          if (styleDecl.value.hidden === true) {
            tagStyleSheet.deleteKeyframesRule(key);
            tagStyleSheet.addNestingRule(tag).deleteDeclaration({
              breakpoint: styleDecl.breakpointId,
              selector: styleDecl.state ?? "",
              property: getKeyframesCssVarName(name),
            });
            continue;
          }
          const scopedName = getScopedKeyframesCssName({
            styleSourceId: styleDecl.styleSourceId,
            breakpointId: styleDecl.breakpointId,
            state: styleDecl.state,
            name,
          });
          tagStyleSheet.setKeyframesRule(key, scopedName, styleDecl.value);
          tagStyleSheet.addNestingRule(tag).setDeclaration({
            breakpoint: styleDecl.breakpointId,
            selector: styleDecl.state ?? "",
            property: getKeyframesCssVarName(name),
            value: { type: "keyword", value: scopedName },
          });
          continue;
        }
        const effectiveDecl = getAnimationAwareStyleDecl(
          styleDecl,
          keyframeScope.getForTag(tag, {
            breakpointId: styleDecl.breakpointId,
            state: styleDecl.state,
          })
        );
        tagStyleSheet.addNestingRule(tag).setDeclaration({
          ...toDeclarationParams(effectiveDecl),
          value: effectiveDecl.value,
        });
      }
      tagStyleSheet.render();
    }
  );

  // add/delete declarations in mixins
  let prevStylesSet = new Set<StyleDecl>();
  let prevTransformValue: undefined | TransformValue;
  // track value transformer to properly serialize var() fallback as unparsed
  // before it was managed css engine but here toValue is invoked by styles renderer directly
  const unsubscribeStyles = computed(
    [$styles, $transformValue],
    (styles, transformValue) => [styles, transformValue] as const
  ).subscribe(([styles, transformValue]) => {
    const { addedStyles, deletedStyles, nextPrevStylesSet } = computeStylesDiff(
      {
        styles,
        transformValue,
        prevStylesSet,
        prevTransformValue,
      }
    );
    prevTransformValue = transformValue;
    prevStylesSet = nextPrevStylesSet;
    // delete before adding declarations by the same key
    for (const styleDecl of deletedStyles) {
      if ($styleSources.get().get(styleDecl.styleSourceId)?.type === "tag") {
        continue;
      }
      const rule = userSheet.addMixinRule(styleDecl.styleSourceId);
      if (isKeyframesProperty(styleDecl.property)) {
        userSheet.deleteKeyframesRule(getStyleDeclKey(styleDecl));
        rule.deleteDeclaration({
          breakpoint: styleDecl.breakpointId,
          selector: styleDecl.state ?? "",
          property: getKeyframesCssVarName(
            getKeyframesName(styleDecl.property)
          ),
        });
        continue;
      }
      rule.deleteDeclaration(toDeclarationParams(styleDecl));
    }
    for (const styleDecl of addedStyles) {
      if ($styleSources.get().get(styleDecl.styleSourceId)?.type === "tag") {
        continue;
      }
      const rule = userSheet.addMixinRule(styleDecl.styleSourceId);
      if (
        isKeyframesProperty(styleDecl.property) &&
        styleDecl.value.type === "keyframes"
      ) {
        const name = getKeyframesName(styleDecl.property);
        const key = getStyleDeclKey(styleDecl);
        if (styleDecl.value.hidden === true) {
          userSheet.deleteKeyframesRule(key);
          rule.deleteDeclaration({
            breakpoint: styleDecl.breakpointId,
            selector: styleDecl.state ?? "",
            property: getKeyframesCssVarName(name),
          });
          continue;
        }
        const scopedName = getScopedKeyframesCssName({
          styleSourceId: styleDecl.styleSourceId,
          breakpointId: styleDecl.breakpointId,
          state: styleDecl.state,
          name,
        });
        userSheet.setKeyframesRule(key, scopedName, styleDecl.value);
        rule.setDeclaration({
          breakpoint: styleDecl.breakpointId,
          selector: styleDecl.state ?? "",
          property: getKeyframesCssVarName(name),
          value: { type: "keyword", value: scopedName },
        });
        continue;
      }
      rule.setDeclaration({
        ...toDeclarationParams(styleDecl),
        value: toVarValue(styleDecl, transformValue),
      });
    }
    renderUserSheetInTheNextFrame();
  });

  // apply mixins to nesting rules
  let prevSelectionsSet = new Set<StyleSourceSelection>();
  const unsubscribeStyleSourceSelections = $styleSourceSelections.subscribe(
    (styleSourceSelections) => {
      const selectionsSet = new Set(styleSourceSelections.values());
      const addedSelections = setDifference(selectionsSet, prevSelectionsSet);
      prevSelectionsSet = selectionsSet;
      for (const { instanceId, values } of addedSelections) {
        const rule = userSheet.addNestingRule(getInstanceSelector(instanceId));
        rule.applyMixins(values);
      }
      renderUserSheetInTheNextFrame();
    }
  );

  // apply per-instance scoped rewrites for animation and animation-name
  // on nesting rules so shared tokens and siblings respect CSS-variable scope
  const appliedAnimationOverrides = new Map<
    string,
    Map<string, ReturnType<typeof toDeclarationParams>>
  >();
  const unsubscribeScopedAnimations = computed(
    [
      $styles,
      $breakpoints,
      $styleSourceSelections,
      $instances,
      $styleSources,
      $allInstanceTags,
      $transformValue,
    ],
    (
      styles,
      breakpoints,
      styleSourceSelections,
      instances,
      styleSources,
      instanceTags,
      transformValue
    ) => ({
      styles,
      breakpoints,
      styleSourceSelections,
      instances,
      styleSources,
      instanceTags,
      transformValue,
    })
  ).subscribe(
    ({
      styles,
      breakpoints,
      styleSourceSelections,
      instances,
      styleSources,
      instanceTags,
      transformValue,
    }) => {
      const animationDeclsBySource = new Map<string, StyleDecl[]>();
      for (const styleDecl of styles.values()) {
        if (
          styleSources.get(styleDecl.styleSourceId)?.type === "tag" ||
          getAnimationRewritableProperty(styleDecl.property) === undefined
        ) {
          continue;
        }
        let list = animationDeclsBySource.get(styleDecl.styleSourceId);
        if (list === undefined) {
          list = [];
          animationDeclsBySource.set(styleDecl.styleSourceId, list);
        }
        list.push(styleDecl);
      }

      const keyframeScope =
        animationDeclsBySource.size > 0
          ? createKeyframeScopeResolver({
              instances,
              breakpoints,
              styleSources,
              styleSourceSelections,
              styles: styles.values(),
              getInstanceTag: (instanceId) => instanceTags.get(instanceId),
            })
          : undefined;

      let updated = false;
      for (const [instanceId, selection] of styleSourceSelections) {
        const effectiveDecls = new Map<string, StyleDecl>();
        for (const sourceId of selection.values) {
          const decls = animationDeclsBySource.get(sourceId);
          if (decls === undefined) {
            continue;
          }
          for (const decl of decls) {
            const key = `${decl.breakpointId}:${decl.state ?? ""}:${hyphenateProperty(decl.property)}`;
            effectiveDecls.set(key, decl);
          }
        }

        const nextOverrides = new Map<
          string,
          ReturnType<typeof toDeclarationParams>
        >();
        for (const [key, decl] of effectiveDecls) {
          const inScopeKeyframeNames =
            keyframeScope !== undefined
              ? keyframeScope.getForInstance(instanceId, {
                  breakpointId: decl.breakpointId,
                  state: decl.state,
                })
              : emptyKeyframeNames;
          const effectiveDecl = getAnimationAwareStyleDecl(
            decl,
            inScopeKeyframeNames
          );
          if (effectiveDecl !== decl) {
            const params = toDeclarationParams(effectiveDecl);
            userSheet
              .addNestingRule(getInstanceSelector(instanceId))
              .setDeclaration({
                ...params,
                value: toVarValue(effectiveDecl, transformValue),
              });
            nextOverrides.set(key, params);
            updated = true;
          }
        }

        const prevOverrides = appliedAnimationOverrides.get(instanceId);
        if (prevOverrides !== undefined) {
          const rule = userSheet.addNestingRule(
            getInstanceSelector(instanceId)
          );
          for (const [key, params] of prevOverrides) {
            if (nextOverrides.has(key) === false) {
              rule.deleteDeclaration(params);
              updated = true;
            }
          }
        }
        if (nextOverrides.size > 0) {
          appliedAnimationOverrides.set(instanceId, nextOverrides);
        } else {
          appliedAnimationOverrides.delete(instanceId);
        }
      }

      for (const [instanceId, prevOverrides] of appliedAnimationOverrides) {
        if (styleSourceSelections.has(instanceId)) {
          continue;
        }
        const rule = userSheet.addNestingRule(getInstanceSelector(instanceId));
        for (const params of prevOverrides.values()) {
          rule.deleteDeclaration(params);
          updated = true;
        }
        appliedAnimationOverrides.delete(instanceId);
      }

      if (updated) {
        renderUserSheetInTheNextFrame();
      }
    }
  );

  const unsubscribeDescendantSelectors = $descendantSelectors.subscribe(
    (descendantSelectors) => {
      let selectorsUpdated = false;
      for (const [instanceId, descendantSelector] of descendantSelectors) {
        // access descendant component rule
        // and change its selector to parent id + selector prop
        const key = `[${idAttribute}="${instanceId}"]`;
        const rule = userSheet.addNestingRule(key);
        // invalidate only when necessary
        if (rule.getSelector() !== descendantSelector) {
          selectorsUpdated = true;
          rule.setSelector(descendantSelector);
        }
      }
      if (selectorsUpdated) {
        renderUserSheetInTheNextFrame();
      }
    }
  );

  return () => {
    unsubscribeBreakpoints();
    unsubscribeStyles();
    unsubscribeStyleSourceSelections();
    unsubscribeScopedAnimations();
    for (const [instanceId, prevOverrides] of appliedAnimationOverrides) {
      const rule = userSheet.addNestingRule(getInstanceSelector(instanceId));
      for (const params of prevOverrides.values()) {
        rule.deleteDeclaration(params);
      }
    }
    appliedAnimationOverrides.clear();
    unsubscribeTagStyles();
    unsubscribeDescendantSelectors();
    unsubscribeTransformValue();
    cancelScheduledRender();
  };
};

export const manageContentEditModeStyles = ({
  signal,
}: {
  signal: AbortSignal;
}) => {
  const unsubscribePreviewMode = subscribeContentEditModeHelperStyles();
  signal.addEventListener("abort", () => {
    unsubscribePreviewMode();
  });
};

export const manageDesignModeStyles = ({ signal }: { signal: AbortSignal }) => {
  const unsubscribeStateStyles = subscribeStateStyles();
  const unsubscribeEphemeralStyle = subscribeEphemeralStyle();
  const unsubscribePreviewMode = subscribeDesignModeHelperStyles();
  signal.addEventListener("abort", () => {
    unsubscribeStateStyles();
    unsubscribeEphemeralStyle();
    unsubscribePreviewMode();
  });
};

export const GlobalStyles = () => {
  const assets = useStore($assets);
  const metas = useStore($registeredComponentMetas);

  useLayoutEffect(() => {
    fontsAndDefaultsSheet.clear();
    addFontRules({
      sheet: fontsAndDefaultsSheet,
      assets,
      assetBaseUrl,
    });
    fontsAndDefaultsSheet.render();
  }, [assets]);

  useLayoutEffect(() => {
    presetSheet.clear();
    presetSheet.addMediaRule("presets");
    for (const [component, meta] of metas) {
      for (const [tag, styles] of Object.entries(meta.presetStyle ?? {})) {
        const rule = presetSheet.addNestingRule(
          getPresetStyleSelector(component, tag)
        );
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
    presetSheet.render();
  }, [metas]);

  return null;
};

const computeInstanceStyles = ({
  selectedInstance,
  selectedStyleState,
  breakpoints,
  styleSourceSelections,
  temporaryTagStyleId,
  instanceTag,
  styles,
}: {
  selectedInstance: Instance | undefined;
  selectedStyleState: string | undefined;
  breakpoints: Map<string, Breakpoint>;
  styleSourceSelections: Map<string, { values: string[] }>;
  temporaryTagStyleId?: string;
  instanceTag?: string;
  styles: Map<string, StyleDecl>;
}) => {
  if (selectedInstance === undefined || selectedStyleState === undefined) {
    return;
  }
  const styleSourceOrder = new Map(
    styleSourceSelections
      .get(selectedInstance.id)
      ?.values.map((id, index) => [id, index + 1] as const)
  );
  if (temporaryTagStyleId) {
    styleSourceOrder.set(temporaryTagStyleId, 0);
  } else if (instanceTag) {
    styleSourceOrder.set(getTagStyleId(instanceTag), 0);
  }
  const instanceStyles: StyleDecl[] = [];
  for (const styleDecl of styles.values()) {
    if (
      styleDecl.state === selectedStyleState &&
      styleSourceOrder.has(styleDecl.styleSourceId)
    ) {
      instanceStyles.push(styleDecl);
    }
  }
  instanceStyles.sort(
    (a, b) =>
      styleSourceOrder.get(a.styleSourceId)! -
      styleSourceOrder.get(b.styleSourceId)!
  );
  return {
    instanceId: selectedInstance.id,
    selectedState: selectedStyleState,
    breakpoints: Array.from(breakpoints.values()),
    styles: instanceStyles,
  };
};

const $instanceStyles = computed(
  [
    $selectedInstance,
    $selectedStyleState,
    $breakpoints,
    $styleSourceSelections,
    $temporaryTagStyleId,
    $instanceTags,
    $styles,
  ],
  (
    selectedInstance,
    selectedStyleState,
    breakpoints,
    styleSourceSelections,
    temporaryTagStyleId,
    instanceTags,
    styles
  ) =>
    computeInstanceStyles({
      selectedInstance,
      selectedStyleState,
      breakpoints,
      styleSourceSelections,
      temporaryTagStyleId,
      instanceTag: selectedInstance
        ? instanceTags.get(selectedInstance.id)
        : undefined,
      styles,
    })
);

/**
 * Render state styles to a stylesheet.
 *
 * For pseudo-classes like :hover, render without state so users can preview
 * the styles without triggering the state.
 * For pseudo-elements and descendant tags, keep the selector so styles apply
 * to the matching element, not the parent.
 */
const getStatePreviewSelector = (state: string) =>
  isPseudoElement(state) || state.startsWith(" ") ? state : "";

const shouldSimulateState = (state: string) =>
  (state.startsWith(":") && isPseudoElement(state) === false) ||
  state.startsWith("[");

const getTagStatePreviewSelector = (
  selector: string,
  tag: string,
  state: string
) => {
  if (state.startsWith(" ")) {
    return `:where(${selector}):where(${tag})${state}`;
  }
  const validation = validateSelector(state);
  const elementState = validation.success ? validation.scopedState : state;
  const descendant = validation.success ? validation.descendant : "";
  return shouldSimulateState(elementState)
    ? `:where(${selector}):is(${tag}, ${tag}${elementState})${descendant}`
    : `:where(${selector})${tag}${getStatePreviewSelector(state)}`;
};

const getInstanceStatePreviewSelector = (selector: string, state: string) => {
  const validation = validateSelector(state);
  const elementState = validation.success ? validation.scopedState : state;
  const descendant = validation.success ? validation.descendant : "";
  if (shouldSimulateState(elementState)) {
    return `${selector}:is(*, ${elementState})${descendant}`;
  }
  const base = state.startsWith(" ") ? `:where(${selector})` : selector;
  return `${base}${getStatePreviewSelector(state)}`;
};

const shouldRenderEphemeralTagState = (
  styleDecl: StyleDecl,
  isTagStyle: boolean,
  source: { name: string; styleSourceId?: string }
) =>
  isTagStyle === false ||
  (source.name !== "overwritten" &&
    (source.styleSourceId === undefined ||
      source.styleSourceId === styleDecl.styleSourceId));

const renderStateStyles = ({
  instanceStyles,
  sheet,
  transformValue,
  toStyleValue,
}: {
  instanceStyles: ReturnType<typeof $instanceStyles.get>;
  sheet: StyleSheetRegular;
  transformValue: TransformValue;
  toStyleValue: (
    styleDecl: StyleDecl,
    transformValue: TransformValue
  ) => StyleValue;
}) => {
  sheet.clear();
  if (instanceStyles === undefined) {
    sheet.render();
    return;
  }
  const { instanceId, selectedState, breakpoints, styles } = instanceStyles;
  for (const breakpoint of breakpoints) {
    sheet.addMediaRule(breakpoint.id, breakpoint);
  }
  const selector = `[${idAttribute}="${instanceId}"]`;
  const keyframeScope = createCanvasKeyframeScopeResolver(
    $styles.get().values()
  );
  for (const styleDecl of styles) {
    const tag = getTagFromStyleId(styleDecl.styleSourceId);
    const previewSelector = tag
      ? getTagStatePreviewSelector(selector, tag, selectedState)
      : getInstanceStatePreviewSelector(selector, selectedState);
    const rule = sheet.addNestingRule(previewSelector);
    if (
      isKeyframesProperty(styleDecl.property) &&
      styleDecl.value.type === "keyframes"
    ) {
      if (styleDecl.value.hidden === true) {
        continue;
      }
      const name = getKeyframesName(styleDecl.property);
      const scopedName = getScopedKeyframesCssName({
        styleSourceId: styleDecl.styleSourceId,
        breakpointId: styleDecl.breakpointId,
        state: styleDecl.state,
        name,
      });
      rule.setDeclaration({
        breakpoint: styleDecl.breakpointId,
        selector: "",
        property: getKeyframesCssVarName(name),
        value: { type: "keyword", value: scopedName },
      });
      continue;
    }
    const inScopeKeyframeNames = tag
      ? keyframeScope.getForTag(tag, {
          breakpointId: styleDecl.breakpointId,
          state: styleDecl.state,
        })
      : keyframeScope.getForInstance(instanceId, {
          breakpointId: styleDecl.breakpointId,
          state: styleDecl.state,
        });
    const effectiveDecl = getAnimationAwareStyleDecl(
      styleDecl,
      inScopeKeyframeNames
    );
    rule.setDeclaration({
      breakpoint: effectiveDecl.breakpointId,
      selector: "",
      property: effectiveDecl.property,
      value: toStyleValue(effectiveDecl, transformValue),
    });
  }
  sheet.setTransformer(transformValue);
  sheet.render();
};

/**
 * render currently selected state styles as stateless
 * in separate sheet and clear when state is not selected
 */
const subscribeStateStyles = () => {
  return $instanceStyles.subscribe((instanceStyles) => {
    renderStateStyles({
      instanceStyles,
      sheet: stateSheet,
      transformValue: $transformValue.get(),
      toStyleValue: (styleDecl, transformValue) =>
        toVarValue(styleDecl, transformValue),
    });
  });
};

const subscribeEphemeralStyle = () => {
  // track custom properties added on previous ephemeral update
  const appliedEphemeralDeclarations = new Map<
    string,
    [StyleDecl, HTMLElement[]]
  >();
  const appliedEphemeralKeyframes = new Set<string>();

  return $ephemeralStyles.subscribe((ephemeralStyles) => {
    const instance = $selectedInstance.get();
    const instanceSelector = $selectedInstanceSelector.get();

    if (instance === undefined || instanceSelector === undefined) {
      return;
    }

    // reset ephemeral styles
    if (ephemeralStyles.length === 0) {
      canvasApi.resetInert();

      for (const [
        styleDecl,
        elements,
      ] of appliedEphemeralDeclarations.values()) {
        document.documentElement.style.removeProperty(
          getEphemeralProperty(styleDecl)
        );

        for (const element of elements) {
          element.style.removeProperty(getEphemeralProperty(styleDecl));
        }
      }
      const savedStyles = $styles.get();
      for (const key of appliedEphemeralKeyframes) {
        const saved = savedStyles.get(key);
        if (
          saved !== undefined &&
          isKeyframesProperty(saved.property) &&
          saved.value.type === "keyframes" &&
          saved.value.hidden !== true
        ) {
          const name = getKeyframesName(saved.property);
          const scopedName = getScopedKeyframesCssName({
            styleSourceId: saved.styleSourceId,
            breakpointId: saved.breakpointId,
            state: saved.state,
            name,
          });
          userSheet.setKeyframesRule(key, scopedName, saved.value);
        } else {
          userSheet.deleteKeyframesRule(key);
        }
      }
      appliedEphemeralKeyframes.clear();
      userSheet.setTransformer($transformValue.get());
      userSheet.render();
      appliedEphemeralDeclarations.clear();
      renderStateStyles({
        instanceStyles: $instanceStyles.get(),
        sheet: stateSheet,
        transformValue: $transformValue.get(),
        toStyleValue: (styleDecl, transformValue) =>
          toVarValue(styleDecl, transformValue),
      });
    }

    // add ephemeral styles
    if (ephemeralStyles.length > 0) {
      canvasApi.setInert();
      const selector = getInstanceSelector(instance.id);
      const rule = userSheet.addNestingRule(selector);
      let ephemeralSheetUpdated = false;
      const keyframeScope = createCanvasKeyframeScopeResolver([
        ...$styles.get().values(),
        ...ephemeralStyles,
      ]);
      for (const styleDecl of ephemeralStyles) {
        const tag = getTagFromStyleId(styleDecl.styleSourceId);
        const isTagStyle = tag !== undefined;
        if (
          isKeyframesProperty(styleDecl.property) &&
          styleDecl.value.type === "keyframes"
        ) {
          if (!isTagStyle) {
            const name = getKeyframesName(styleDecl.property);
            const key = getStyleDeclKey(styleDecl);
            if (styleDecl.value.hidden === true) {
              userSheet.deleteKeyframesRule(key);
            } else {
              const scopedName = getScopedKeyframesCssName({
                styleSourceId: styleDecl.styleSourceId,
                breakpointId: styleDecl.breakpointId,
                state: styleDecl.state,
                name,
              });
              userSheet.setKeyframesRule(key, scopedName, styleDecl.value);
            }
            appliedEphemeralKeyframes.add(key);
            ephemeralSheetUpdated = true;
          }
          continue;
        }
        const inScopeKeyframeNames =
          tag !== undefined
            ? keyframeScope.getForTag(tag, {
                breakpointId: styleDecl.breakpointId,
                state: styleDecl.state,
              })
            : keyframeScope.getForInstance(instance.id, {
                breakpointId: styleDecl.breakpointId,
                state: styleDecl.state,
              });
        const effectiveDecl = getAnimationAwareStyleDecl(
          styleDecl,
          inScopeKeyframeNames
        );
        // update custom property
        document.documentElement.style.setProperty(
          getEphemeralProperty(effectiveDecl),
          toValue(effectiveDecl.value, $transformValue.get())
        );

        // We need to apply the custom property to the selected element as well.
        // Otherwise, variables defined on it will not be visible on documentElement.
        const elements = getAllElementsByInstanceSelector(instanceSelector);
        for (const element of elements) {
          element.style.setProperty(
            getEphemeralProperty(effectiveDecl),
            toValue(effectiveDecl.value, $transformValue.get())
          );
        }

        // Lazily add a rule to the user stylesheet (it might not be created yet if no styles have been added to the instance property).
        const styleDeclKey = getStyleDeclKey(effectiveDecl);
        if (appliedEphemeralDeclarations.has(styleDeclKey) === false) {
          ephemeralSheetUpdated = true;

          // Use the actual style value as a fallback (non-ephemeral); see the "Lazy" comment above.
          const computedStyleDecl = createComputedStyleDeclStore(
            hyphenateProperty(effectiveDecl.property)
          ).get();

          const fallbackValue = rewriteAnimationStyleValue(
            effectiveDecl.property,
            computedStyleDecl.cascadedValue,
            inScopeKeyframeNames
          );

          const value = toVarValue(
            effectiveDecl,
            $transformValue.get(),
            fallbackValue
          );

          if (!isTagStyle) {
            const mixinRule = userSheet.addMixinRule(
              effectiveDecl.styleSourceId
            );
            mixinRule.setDeclaration({
              ...toDeclarationParams(effectiveDecl),
              value,
            });
            rule.addMixin(effectiveDecl.styleSourceId);
          }

          // When editing state styles (e.g., :hover), also render var() in stateSheet
          // so ephemeral updates are visible in the state preview
          if (
            effectiveDecl.state !== undefined &&
            shouldRenderEphemeralTagState(
              effectiveDecl,
              isTagStyle,
              computedStyleDecl.source
            )
          ) {
            const previewSelector = tag
              ? getTagStatePreviewSelector(selector, tag, effectiveDecl.state)
              : getInstanceStatePreviewSelector(selector, effectiveDecl.state);
            const stateRule = stateSheet.addNestingRule(previewSelector);
            stateRule.setDeclaration({
              breakpoint: effectiveDecl.breakpointId,
              selector: "",
              property: effectiveDecl.property,
              value,
            });
          }
        }
        appliedEphemeralDeclarations.set(styleDeclKey, [
          effectiveDecl,
          elements,
        ]);
      }
      // avoid stylesheet rerendering on every ephemeral update
      if (ephemeralSheetUpdated) {
        userSheet.render();
        stateSheet.render();
      }
    }
  });
};

export const __testing__ = {
  getEphemeralProperty,
  getInstanceSelector,
  getPresetStyleSelector,
  getStatePreviewSelector,
  shouldRenderEphemeralTagState,
  computeDescendantSelectors,
  computeInstanceStyles,
  computeEditableCursorRules,
  computeStylesDiff,
  toDeclarationParams,
  toVarValue,
  renderStateStyles,
  subscribeStateStyles,
  subscribeEphemeralStyle,
  simulateConditionBreakpoints,
  shouldRenderInBackgroundTask,
};
