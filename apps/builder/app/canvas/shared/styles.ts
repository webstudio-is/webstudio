import { useLayoutEffect } from "react";
import { atom, computed } from "nanostores";
import { useStore } from "@nanostores/react";
import {
  type Instance,
  ROOT_INSTANCE_ID,
  getStyleDeclKey,
  getTagFromStyleId,
  descendantComponent,
  rootComponent,
  type Breakpoint,
  type StyleDecl,
  type StyleSource,
  type StyleSourceSelection,
  createImageValueTransformer,
  addFontRules,
  addKeyframesRules,
  getTagStyleId,
  buildReducedMotionIndex,
  getInstanceReducedMotionStates,
  REDUCED_MOTION_MEDIA_CONDITION,
  type ReducedMotionIndex,
} from "@webstudio-is/sdk";
import { inflatedAttribute, idAttribute } from "@webstudio-is/react-sdk";
import { INFLATE_PADDING } from "~/canvas/inflator";
import {
  isPseudoElement,
  parseMediaCondition,
  validateSelector,
} from "@webstudio-is/css-data";
import {
  type KeyframesProperty,
  type StyleProperty,
  type StyleValue,
  type MediaRuleOptions,
  type StyleSheetRegular,
  type TransformValue,
  type VarValue,
  createRegularStyleSheet,
  getSimulatedReducedMotionMode,
  hyphenateProperty,
  isAnimationMotionProperty,
  isAnimationProperty,
  isKeyframesProperty,
  isReducedMotionMediaCondition,
  simulateMediaFeatureCondition,
  simulateReducedMotionMediaCondition,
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
  getRootLocalStyleSourceIds,
  type InstanceSelector,
} from "@webstudio-is/project-build/runtime";
import { getAllElementsByInstanceSelector } from "~/shared/dom-utils";
import {
  $instanceTags,
  createComputedStyleDeclStore,
} from "~/builder/features/style-panel/shared/model";
import { cssVar, declareCssVar } from "@webstudio-is/design-system";

const userSheet = createRegularStyleSheet({ name: "user-styles" });
const userReducedMotionSheet = createRegularStyleSheet({
  name: "user-reduced-motion-styles",
});
const userExplicitReducedMotionSheet = createRegularStyleSheet({
  name: "user-explicit-reduced-motion-styles",
});
const stateSheet = createRegularStyleSheet({ name: "state-styles" });
const stateReducedMotionSheet = createRegularStyleSheet({
  name: "state-reduced-motion-styles",
});
const stateExplicitReducedMotionSheet = createRegularStyleSheet({
  name: "state-explicit-reduced-motion-styles",
});
const helpersSheet = createRegularStyleSheet({ name: "helpers" });
const fontsAndDefaultsSheet = createRegularStyleSheet({
  name: "fonts-and-defaults",
});
const presetSheet = createRegularStyleSheet({ name: "preset-styles" });
const tagStyleSheet = createRegularStyleSheet({ name: "tag-style-styles" });
const tagStateSheet = createRegularStyleSheet({ name: "tag-state-styles" });
const tagReducedMotionSheet = createRegularStyleSheet({
  name: "tag-reduced-motion-styles",
});
const tagStateReducedMotionSheet = createRegularStyleSheet({
  name: "tag-state-reduced-motion-styles",
});
const tagExplicitReducedMotionSheet = createRegularStyleSheet({
  name: "tag-explicit-reduced-motion-styles",
});
const tagStateExplicitReducedMotionSheet = createRegularStyleSheet({
  name: "tag-state-explicit-reduced-motion-styles",
});

const clearStateSheets = () => {
  tagStateSheet.clear();
  tagStateSheet.render();
  tagStateReducedMotionSheet.clear();
  tagStateReducedMotionSheet.render();
  tagStateExplicitReducedMotionSheet.clear();
  tagStateExplicitReducedMotionSheet.render();
  stateSheet.clear();
  stateSheet.render();
  stateReducedMotionSheet.clear();
  stateReducedMotionSheet.render();
  stateExplicitReducedMotionSheet.clear();
  stateExplicitReducedMotionSheet.render();
};

const REDUCED_MOTION_BREAKPOINT_ID = "__ws_reduced_motion__";
const ANIMATION_NONE_VALUE = { type: "keyword", value: "none" } as const;
const EMPTY_EPHEMERAL_STYLES: StyleDecl[] = [];

const hasRelevantReducedMotionEphemeralStyle = (
  ephemeralStyles: readonly StyleDecl[]
): boolean =>
  ephemeralStyles.some(
    (styleDecl) =>
      isAnimationMotionProperty(styleDecl.property) ||
      isKeyframesProperty(styleDecl.property)
  );

let activeStylesSubscriptions = 0;
const $activeEphemeralStyleSubscriptions = atom(0);
const $activeEphemeralStyles = computed(
  [$activeEphemeralStyleSubscriptions, $ephemeralStyles],
  (activeSubscriptions, ephemeralStyles) =>
    activeSubscriptions > 0 ? ephemeralStyles : EMPTY_EPHEMERAL_STYLES
);

const getPureReducedMotionBreakpointIds = (
  breakpoints: Iterable<Breakpoint>
): Set<string> => {
  const ids = new Set<string>();
  for (const breakpoint of breakpoints) {
    if (isReducedMotionMediaCondition(breakpoint.condition)) {
      ids.add(breakpoint.id);
    }
  }
  return ids;
};

const $pureReducedMotionBreakpointIds = computed($breakpoints, (breakpoints) =>
  getPureReducedMotionBreakpointIds(breakpoints.values())
);
const $selectedBreakpointCondition = computed(
  $selectedBreakpoint,
  (breakpoint) => breakpoint?.condition
);
const $reducedMotionEphemeralStyles = computed(
  $activeEphemeralStyles,
  (ephemeralStyles) =>
    hasRelevantReducedMotionEphemeralStyle(ephemeralStyles)
      ? ephemeralStyles
      : EMPTY_EPHEMERAL_STYLES
);
const $reducedMotionEphemeralInstanceId = computed(
  [$reducedMotionEphemeralStyles, $selectedInstance],
  (ephemeralStyles, selectedInstance) =>
    ephemeralStyles.length > 0 ? selectedInstance?.id : undefined
);
const $explicitReducedMotionEphemeralStyles = computed(
  [$pureReducedMotionBreakpointIds, $activeEphemeralStyles],
  (pureReducedMotionBreakpointIds, ephemeralStyles) =>
    pureReducedMotionBreakpointIds.size > 0 &&
    ephemeralStyles.some(
      (styleDecl) =>
        pureReducedMotionBreakpointIds.has(styleDecl.breakpointId) &&
        (isAnimationProperty(styleDecl.property) ||
          isKeyframesProperty(styleDecl.property))
    )
      ? ephemeralStyles
      : EMPTY_EPHEMERAL_STYLES
);
const $explicitReducedMotionEphemeralInstanceId = computed(
  [$explicitReducedMotionEphemeralStyles, $selectedInstance],
  (ephemeralStyles, selectedInstance) =>
    ephemeralStyles.length > 0 ? selectedInstance?.id : undefined
);

const resolveTagFromStyleSourceId = (
  styleSourceId: string,
  styleSources: ReadonlyMap<string, StyleSource>
): string | undefined => {
  const source = styleSources.get(styleSourceId);
  if (source !== undefined) {
    return source.type === "tag" ? source.tag : undefined;
  }
  return getTagFromStyleId(styleSourceId);
};

const $tagEphemeralStyles = computed(
  [$activeEphemeralStyles, $styleSources],
  (ephemeralStyles, styleSources) =>
    ephemeralStyles.some(
      (styleDecl) =>
        isKeyframesProperty(styleDecl.property) === false &&
        styleDecl.value.type !== "keyframes" &&
        resolveTagFromStyleSourceId(styleDecl.styleSourceId, styleSources) !==
          undefined
    )
      ? ephemeralStyles
      : EMPTY_EPHEMERAL_STYLES
);

const $keyframesEphemeralStyles = computed(
  $activeEphemeralStyles,
  (ephemeralStyles) =>
    ephemeralStyles.some((styleDecl) => isKeyframesProperty(styleDecl.property))
      ? ephemeralStyles
      : EMPTY_EPHEMERAL_STYLES
);

const $keyframesEphemeralInstanceId = computed(
  [$keyframesEphemeralStyles, $selectedInstance],
  (ephemeralStyles, selectedInstance) =>
    ephemeralStyles.length > 0 ? selectedInstance?.id : undefined
);

const addReducedMotionNoneRule = (
  sheet: StyleSheetRegular,
  selector: string,
  states: readonly string[]
) => {
  if (states.length === 0) {
    return;
  }
  const rule = sheet.addNestingRule(selector);
  for (const state of states) {
    rule.setDeclaration({
      breakpoint: REDUCED_MOTION_BREAKPOINT_ID,
      selector: state,
      property: "animation-name",
      value: ANIMATION_NONE_VALUE,
    });
  }
};

const appendUniqueStyleSourceIds = (
  baseIds: readonly string[],
  extraIds: readonly string[]
): string[] => {
  const merged = [...baseIds];
  for (const id of extraIds) {
    if (merged.includes(id) === false) {
      merged.push(id);
    }
  }
  return merged;
};

const forEachInstanceStyleSources = ({
  styleSourceSelections,
  selectedInstanceId,
  selectedExtraSourceIds,
  onInstance,
}: {
  styleSourceSelections: ReadonlyMap<string, StyleSourceSelection>;
  selectedInstanceId: Instance["id"] | undefined;
  selectedExtraSourceIds: string[];
  onInstance: (instanceId: Instance["id"], styleSourceIds: string[]) => void;
}) => {
  let processedSelectedInstance = false;
  for (const { instanceId, values } of styleSourceSelections.values()) {
    if (
      instanceId === selectedInstanceId &&
      selectedExtraSourceIds.length > 0
    ) {
      processedSelectedInstance = true;
      onInstance(
        instanceId,
        appendUniqueStyleSourceIds(values, selectedExtraSourceIds)
      );
    } else {
      onInstance(instanceId, values);
    }
  }
  if (
    selectedInstanceId !== undefined &&
    processedSelectedInstance === false &&
    selectedExtraSourceIds.length > 0
  ) {
    onInstance(selectedInstanceId, selectedExtraSourceIds);
  }
};

const buildCanvasReducedMotionIndex = ({
  breakpoints,
  styles,
  ephemeralStyles,
  styleSources,
  styleSourceSelections,
  selectedInstanceId,
}: {
  breakpoints: Iterable<Breakpoint>;
  styles: Iterable<StyleDecl>;
  ephemeralStyles: readonly StyleDecl[];
  styleSources: ReadonlyMap<string, StyleSource>;
  styleSourceSelections: ReadonlyMap<string, StyleSourceSelection>;
  selectedInstanceId: Instance["id"] | undefined;
}): ReducedMotionIndex => {
  if (ephemeralStyles.length === 0) {
    return buildReducedMotionIndex({
      breakpoints,
      styles,
      styleSources: styleSources.values(),
      styleSourceSelections: styleSourceSelections.values(),
    });
  }

  const effectiveStyleSources = Array.from(styleSources.values());
  const effectiveStyleSourceSelections = Array.from(
    styleSourceSelections.values()
  );
  const ephemeralRootLocalIds: string[] = [];
  const seenEphemeralSourceIds = new Set<string>();

  for (const styleDecl of ephemeralStyles) {
    const { styleSourceId } = styleDecl;
    if (
      styleSources.has(styleSourceId) ||
      seenEphemeralSourceIds.has(styleSourceId)
    ) {
      continue;
    }
    const tag = getTagFromStyleId(styleSourceId);
    if (tag !== undefined) {
      seenEphemeralSourceIds.add(styleSourceId);
      effectiveStyleSources.push({ type: "tag", id: styleSourceId, tag });
    } else if (
      selectedInstanceId === ROOT_INSTANCE_ID &&
      isKeyframesProperty(styleDecl.property)
    ) {
      seenEphemeralSourceIds.add(styleSourceId);
      ephemeralRootLocalIds.push(styleSourceId);
      effectiveStyleSources.push({ type: "local", id: styleSourceId });
    }
  }

  if (ephemeralRootLocalIds.length > 0) {
    const existingRootIndex = effectiveStyleSourceSelections.findIndex(
      (selection) => selection.instanceId === ROOT_INSTANCE_ID
    );
    if (existingRootIndex === -1) {
      effectiveStyleSourceSelections.push({
        instanceId: ROOT_INSTANCE_ID,
        values: ephemeralRootLocalIds,
      });
    } else {
      const existingRoot = effectiveStyleSourceSelections[existingRootIndex];
      effectiveStyleSourceSelections[existingRootIndex] = {
        ...existingRoot,
        values: appendUniqueStyleSourceIds(
          existingRoot.values,
          ephemeralRootLocalIds
        ),
      };
    }
  }

  return buildReducedMotionIndex({
    breakpoints,
    styles: [...styles, ...ephemeralStyles],
    styleSources: effectiveStyleSources,
    styleSourceSelections: effectiveStyleSourceSelections,
  });
};

const $canvasReducedMotionIndex = computed(
  [
    $breakpoints,
    $styles,
    $reducedMotionEphemeralStyles,
    $styleSources,
    $styleSourceSelections,
    $reducedMotionEphemeralInstanceId,
  ],
  (
    breakpoints,
    styles,
    ephemeralStyles,
    styleSources,
    styleSourceSelections,
    selectedInstanceId
  ) =>
    buildCanvasReducedMotionIndex({
      breakpoints: breakpoints.values(),
      styles: styles.values(),
      ephemeralStyles,
      styleSources,
      styleSourceSelections,
      selectedInstanceId,
    })
);

const collectRootKeyframes = ({
  styles,
  ephemeralStyles,
  styleSources,
  styleSourceSelections,
  selectedInstanceId,
  includeBreakpoint,
}: {
  styles: Iterable<StyleDecl>;
  ephemeralStyles: readonly StyleDecl[];
  styleSources: ReadonlyMap<string, StyleSource>;
  styleSourceSelections: ReadonlyMap<string, StyleSourceSelection>;
  selectedInstanceId: Instance["id"] | undefined;
  includeBreakpoint: (breakpointId: Breakpoint["id"]) => boolean;
}) => {
  const rootStyleSourceOrder = getRootLocalStyleSourceIds({
    styleSources,
    styleSourceSelections,
  });
  const rootStyleSourceIds = new Set(rootStyleSourceOrder);
  const effectiveRootOrder = [...rootStyleSourceOrder];
  const mergedKeyframes = new Map<string, StyleDecl>();

  for (const styleDecl of styles) {
    if (
      rootStyleSourceIds.has(styleDecl.styleSourceId) === false ||
      isKeyframesProperty(styleDecl.property) === false ||
      includeBreakpoint(styleDecl.breakpointId) === false
    ) {
      continue;
    }
    mergedKeyframes.set(getStyleDeclKey(styleDecl), styleDecl);
  }

  let hasEphemeralKeyframes = false;
  for (const styleDecl of ephemeralStyles) {
    if (
      isKeyframesProperty(styleDecl.property) === false ||
      includeBreakpoint(styleDecl.breakpointId) === false ||
      resolveTagFromStyleSourceId(styleDecl.styleSourceId, styleSources) !==
        undefined
    ) {
      continue;
    }
    const existingSource = styleSources.get(styleDecl.styleSourceId);
    if (existingSource !== undefined && existingSource.type !== "local") {
      continue;
    }
    const isRootLocalSource =
      rootStyleSourceIds.has(styleDecl.styleSourceId) ||
      (selectedInstanceId === ROOT_INSTANCE_ID && existingSource === undefined);
    if (isRootLocalSource === false) {
      continue;
    }
    hasEphemeralKeyframes = true;
    if (rootStyleSourceIds.has(styleDecl.styleSourceId) === false) {
      rootStyleSourceIds.add(styleDecl.styleSourceId);
      effectiveRootOrder.push(styleDecl.styleSourceId);
    }
    mergedKeyframes.set(getStyleDeclKey(styleDecl), styleDecl);
  }

  return { mergedKeyframes, effectiveRootOrder, hasEphemeralKeyframes };
};

// Only animation properties on pure reduced-motion breakpoints are deferred to
// the late explicit sheets (after automatic `animation-name: none`). Non-animation
// properties stay in the main sheets so they retain established compareMedia
// precedence (base < condition < width-based), matching Style Panel and inflator.
const isExplicitReducedMotionStyleDecl = (
  styleDecl: Pick<StyleDecl, "breakpointId" | "property">,
  pureReducedMotionBreakpointIds: ReadonlySet<string>
): boolean =>
  pureReducedMotionBreakpointIds.has(styleDecl.breakpointId) &&
  isAnimationProperty(styleDecl.property);

const getEphemeralNonTagStyleSourceIds = (
  ephemeralStyles: readonly StyleDecl[],
  styleSources: ReadonlyMap<string, StyleSource>,
  pureReducedMotionBreakpointIds?: ReadonlySet<string>
): string[] => {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const styleDecl of ephemeralStyles) {
    if (
      pureReducedMotionBreakpointIds !== undefined &&
      isExplicitReducedMotionStyleDecl(
        styleDecl,
        pureReducedMotionBreakpointIds
      ) === false
    ) {
      continue;
    }
    if (isKeyframesStyleDecl(styleDecl)) {
      continue;
    }
    if (
      resolveTagFromStyleSourceId(styleDecl.styleSourceId, styleSources) !==
      undefined
    ) {
      continue;
    }
    if (seen.has(styleDecl.styleSourceId) === false) {
      seen.add(styleDecl.styleSourceId);
      ids.push(styleDecl.styleSourceId);
    }
  }
  return ids;
};

const getReducedMotionMediaRuleOptions = (
  selectedBreakpoint: Partial<Breakpoint> | undefined
): MediaRuleOptions => {
  const simulatedMode = getSimulatedReducedMotionMode(
    selectedBreakpoint?.condition
  );
  if (simulatedMode === "reduce") {
    return { mediaType: "all" };
  }
  if (simulatedMode === "no-preference") {
    return { mediaType: "not all" };
  }
  return { condition: REDUCED_MOTION_MEDIA_CONDITION };
};

/**
 * maintain order of rendered stylesheets
 * should be invoked before any subscription
 */
export const mountStyles = () => {
  fontsAndDefaultsSheet.render();
  presetSheet.render();
  tagStyleSheet.render();
  tagStateSheet.render();
  tagReducedMotionSheet.render();
  tagStateReducedMotionSheet.render();
  tagExplicitReducedMotionSheet.render();
  tagStateExplicitReducedMotionSheet.render();
  userSheet.render();
  stateSheet.render();
  userReducedMotionSheet.render();
  stateReducedMotionSheet.render();
  userExplicitReducedMotionSheet.render();
  stateExplicitReducedMotionSheet.render();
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

/**
 * Convert StyleDecl to declaration params for sheet operations.
 */
const toDeclarationParams = (styleDecl: StyleDecl) => ({
  breakpoint: styleDecl.breakpointId,
  selector: styleDecl.state ?? "",
  property: styleDecl.property,
});

const isKeyframesStyleDecl = (styleDecl: StyleDecl) =>
  isKeyframesProperty(styleDecl.property) ||
  styleDecl.value.type === "keyframes";

const isNonKeyframesStyleDecl = (
  styleDecl: StyleDecl
): styleDecl is Omit<StyleDecl, "property"> & {
  property: Exclude<StyleProperty, KeyframesProperty>;
} => isKeyframesStyleDecl(styleDecl) === false;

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
  selectedBreakpoint: Partial<Breakpoint> | undefined;
}): Map<string, MediaRuleOptions> => {
  const result = new Map<string, MediaRuleOptions>();
  const simulatedReducedMotion = getSimulatedReducedMotionMode(
    selectedBreakpoint?.condition
  );
  const simulated =
    simulatedReducedMotion === undefined && selectedBreakpoint?.condition
      ? parseMediaCondition(selectedBreakpoint.condition)
      : undefined;
  const nonReducedMotionSimulated =
    simulated?.feature === "prefers-reduced-motion" ? undefined : simulated;
  for (const breakpoint of breakpoints) {
    if (breakpoint.condition !== undefined) {
      if (simulatedReducedMotion !== undefined) {
        const simulatedOptions = simulateReducedMotionMediaCondition(
          breakpoint.condition,
          simulatedReducedMotion
        );
        if (simulatedOptions !== undefined) {
          result.set(breakpoint.id, simulatedOptions);
          continue;
        }
      } else if (nonReducedMotionSimulated !== undefined) {
        const simulatedOptions = simulateMediaFeatureCondition(
          breakpoint.condition,
          nonReducedMotionSimulated.feature,
          nonReducedMotionSimulated.value
        );
        if (simulatedOptions !== undefined) {
          result.set(breakpoint.id, simulatedOptions);
          continue;
        }
      }
    }
    result.set(breakpoint.id, breakpoint);
  }
  return result;
};

const $simulatedBreakpoints = computed(
  [$breakpoints, $selectedBreakpointCondition],
  (breakpoints, selectedCondition) =>
    simulateConditionBreakpoints({
      breakpoints: breakpoints.values(),
      selectedBreakpoint:
        selectedCondition === undefined
          ? undefined
          : { condition: selectedCondition },
    })
);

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
  activeStylesSubscriptions += 1;
  let unsubscribed = false;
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
          if (unsubscribed) {
            return;
          }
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
        if (unsubscribed) {
          return;
        }
        userSheet.setTransformer($transformValue.get());
        userSheet.render();
      }),
    };
  };

  const unsubscribeBreakpoints = $simulatedBreakpoints.subscribe(
    (mediaRules) => {
      for (const [id, options] of mediaRules) {
        userSheet.addMediaRule(id, options);
      }
      renderUserSheetInTheNextFrame();
    }
  );

  const unsubscribeTransformValue = $transformValue.subscribe(() => {
    renderUserSheetInTheNextFrame();
  });

  const unsubscribeTagStyles = computed(
    [
      $styleSources,
      $styles,
      $pureReducedMotionBreakpointIds,
      $simulatedBreakpoints,
      $transformValue,
      $tagEphemeralStyles,
    ],
    (
      styleSources,
      styles,
      pureReducedMotionBreakpointIds,
      mediaRules,
      transformValue,
      ephemeralStyles
    ) => ({
      styleSources,
      styles,
      pureReducedMotionBreakpointIds,
      mediaRules,
      transformValue,
      ephemeralStyles,
    })
  ).subscribe(
    ({
      styleSources,
      styles,
      pureReducedMotionBreakpointIds,
      mediaRules,
      transformValue,
      ephemeralStyles,
    }) => {
      tagStyleSheet.clear();
      tagExplicitReducedMotionSheet.clear();
      tagStyleSheet.setTransformer(transformValue);
      tagExplicitReducedMotionSheet.setTransformer(transformValue);
      for (const [id, options] of mediaRules) {
        tagStyleSheet.addMediaRule(id, options);
        if (pureReducedMotionBreakpointIds.has(id)) {
          tagExplicitReducedMotionSheet.addMediaRule(id, options);
        }
      }
      for (const source of styleSources.values()) {
        if (source.type === "tag") {
          tagStyleSheet.addNestingRule(source.tag);
          tagExplicitReducedMotionSheet.addNestingRule(source.tag);
        }
      }
      for (const styleDecl of [...styles.values(), ...ephemeralStyles]) {
        const tag = resolveTagFromStyleSourceId(
          styleDecl.styleSourceId,
          styleSources
        );
        if (tag === undefined) {
          continue;
        }
        if (isKeyframesStyleDecl(styleDecl)) {
          continue;
        }
        const targetSheet = isExplicitReducedMotionStyleDecl(
          styleDecl,
          pureReducedMotionBreakpointIds
        )
          ? tagExplicitReducedMotionSheet
          : tagStyleSheet;
        targetSheet.addNestingRule(tag).setDeclaration({
          ...toDeclarationParams(styleDecl),
          value: styleDecl.value,
        });
      }
      tagStyleSheet.render();
      tagExplicitReducedMotionSheet.render();
    }
  );

  const unsubscribeReducedMotionStyles = computed(
    [
      $canvasReducedMotionIndex,
      $selectedBreakpointCondition,
      $reducedMotionEphemeralStyles,
      $styleSources,
      $styleSourceSelections,
      $descendantSelectors,
      $reducedMotionEphemeralInstanceId,
    ],
    (
      reducedMotionIndex,
      selectedCondition,
      ephemeralStyles,
      styleSources,
      styleSourceSelections,
      descendantSelectors,
      selectedInstanceId
    ) => ({
      reducedMotionIndex,
      selectedCondition,
      ephemeralStyles,
      styleSources,
      styleSourceSelections,
      descendantSelectors,
      selectedInstanceId,
    })
  ).subscribe(
    ({
      reducedMotionIndex,
      selectedCondition,
      ephemeralStyles,
      styleSources,
      styleSourceSelections,
      descendantSelectors,
      selectedInstanceId,
    }) => {
      tagReducedMotionSheet.clear();
      userReducedMotionSheet.clear();
      const mediaOptions = getReducedMotionMediaRuleOptions(
        selectedCondition === undefined
          ? undefined
          : { condition: selectedCondition }
      );
      tagReducedMotionSheet.addMediaRule(
        REDUCED_MOTION_BREAKPOINT_ID,
        mediaOptions
      );
      userReducedMotionSheet.addMediaRule(
        REDUCED_MOTION_BREAKPOINT_ID,
        mediaOptions
      );

      const selectedExtraSources = getEphemeralNonTagStyleSourceIds(
        ephemeralStyles,
        styleSources
      );

      forEachInstanceStyleSources({
        styleSourceSelections,
        selectedInstanceId,
        selectedExtraSourceIds: selectedExtraSources,
        onInstance: (instanceId, styleSourceIds) => {
          const states = getInstanceReducedMotionStates({
            index: reducedMotionIndex,
            styleSourceIds,
          });
          if (states.length === 0) {
            return;
          }
          const instanceSelector =
            descendantSelectors.get(instanceId) ??
            getInstanceSelector(instanceId);
          addReducedMotionNoneRule(
            userReducedMotionSheet,
            instanceSelector,
            states
          );
        },
      });

      for (const [tag, styleSourceId] of reducedMotionIndex.tagStyleIdByTag) {
        addReducedMotionNoneRule(
          tagReducedMotionSheet,
          tag,
          getInstanceReducedMotionStates({
            index: reducedMotionIndex,
            styleSourceIds: [styleSourceId],
          })
        );
      }

      tagReducedMotionSheet.render();
      userReducedMotionSheet.render();
    }
  );

  // Render explicit pure reduced-motion breakpoints for non-tag sources after
  // userReducedMotionSheet so author overrides win over responsive breakpoints
  // and automatic reduced-motion rules.
  let hadPureReducedMotionBreakpoints: boolean | undefined;
  const unsubscribeExplicitReducedMotionUserStyles = computed(
    [
      $pureReducedMotionBreakpointIds,
      $simulatedBreakpoints,
      $styles,
      $explicitReducedMotionEphemeralStyles,
      $styleSources,
      $styleSourceSelections,
      $descendantSelectors,
      $transformValue,
      $explicitReducedMotionEphemeralInstanceId,
    ],
    (
      pureReducedMotionBreakpointIds,
      mediaRules,
      styles,
      ephemeralStyles,
      styleSources,
      styleSourceSelections,
      descendantSelectors,
      transformValue,
      selectedInstanceId
    ) => ({
      pureReducedMotionBreakpointIds,
      mediaRules,
      styles,
      ephemeralStyles,
      styleSources,
      styleSourceSelections,
      descendantSelectors,
      transformValue,
      selectedInstanceId,
    })
  ).subscribe(
    ({
      pureReducedMotionBreakpointIds,
      mediaRules,
      styles,
      ephemeralStyles,
      styleSources,
      styleSourceSelections,
      descendantSelectors,
      transformValue,
      selectedInstanceId,
    }) => {
      if (pureReducedMotionBreakpointIds.size === 0) {
        if (hadPureReducedMotionBreakpoints === false) {
          return;
        }
        hadPureReducedMotionBreakpoints = false;
        userExplicitReducedMotionSheet.clear();
        userExplicitReducedMotionSheet.setTransformer(transformValue);
        userExplicitReducedMotionSheet.render();
        return;
      }
      hadPureReducedMotionBreakpoints = true;

      userExplicitReducedMotionSheet.clear();
      userExplicitReducedMotionSheet.setTransformer(transformValue);
      for (const breakpointId of pureReducedMotionBreakpointIds) {
        const options = mediaRules.get(breakpointId);
        if (options !== undefined) {
          userExplicitReducedMotionSheet.addMediaRule(breakpointId, options);
        }
      }
      for (const styleDecl of [...styles.values(), ...ephemeralStyles]) {
        if (
          isExplicitReducedMotionStyleDecl(
            styleDecl,
            pureReducedMotionBreakpointIds
          ) === false ||
          isKeyframesStyleDecl(styleDecl) ||
          resolveTagFromStyleSourceId(styleDecl.styleSourceId, styleSources) !==
            undefined
        ) {
          continue;
        }
        const rule = userExplicitReducedMotionSheet.addMixinRule(
          styleDecl.styleSourceId
        );
        rule.setDeclaration({
          ...toDeclarationParams(styleDecl),
          value: toVarValue(styleDecl, transformValue),
        });
      }

      const selectedExtraMixins = getEphemeralNonTagStyleSourceIds(
        ephemeralStyles,
        styleSources,
        pureReducedMotionBreakpointIds
      );

      const { mergedKeyframes, effectiveRootOrder } = collectRootKeyframes({
        styles: styles.values(),
        ephemeralStyles,
        styleSources,
        styleSourceSelections,
        selectedInstanceId,
        includeBreakpoint: (breakpointId) =>
          pureReducedMotionBreakpointIds.has(breakpointId),
      });

      addKeyframesRules({
        sheet: userExplicitReducedMotionSheet,
        styles: mergedKeyframes.values(),
        rootStyleSourceOrder: effectiveRootOrder,
      });

      forEachInstanceStyleSources({
        styleSourceSelections,
        selectedInstanceId,
        selectedExtraSourceIds: selectedExtraMixins,
        onInstance: (instanceId, styleSourceIds) => {
          const selector =
            descendantSelectors.get(instanceId) ??
            getInstanceSelector(instanceId);
          const rule = userExplicitReducedMotionSheet.addNestingRule(selector);
          rule.applyMixins(styleSourceIds);
        },
      });
      userExplicitReducedMotionSheet.render();
    }
  );

  // add/delete declarations in mixins
  let prevStylesSet = new Set<StyleDecl>();
  let prevTransformValue: undefined | TransformValue;
  let prevPureReducedMotionBreakpointIds = new Set<string>();
  // track value transformer to properly serialize var() fallback as unparsed
  // before it was managed css engine but here toValue is invoked by styles renderer directly
  const unsubscribeStyles = computed(
    [$styles, $transformValue, $pureReducedMotionBreakpointIds],
    (styles, transformValue, pureReducedMotionBreakpointIds) =>
      [styles, transformValue, pureReducedMotionBreakpointIds] as const
  ).subscribe(([styles, transformValue, pureReducedMotionBreakpointIds]) => {
    const pureRmChanged =
      pureReducedMotionBreakpointIds.size !==
        prevPureReducedMotionBreakpointIds.size ||
      Array.from(pureReducedMotionBreakpointIds).some(
        (id) => prevPureReducedMotionBreakpointIds.has(id) === false
      );
    let effectivePrevStylesSet = prevStylesSet;
    if (pureRmChanged) {
      effectivePrevStylesSet = new Set<StyleDecl>();
      for (const styleDecl of prevStylesSet) {
        if (
          isExplicitReducedMotionStyleDecl(
            styleDecl,
            prevPureReducedMotionBreakpointIds
          )
        ) {
          continue;
        }
        if (
          isExplicitReducedMotionStyleDecl(
            styleDecl,
            pureReducedMotionBreakpointIds
          )
        ) {
          if (
            $styleSources.get().get(styleDecl.styleSourceId)?.type !== "tag" &&
            isKeyframesStyleDecl(styleDecl) === false
          ) {
            const rule = userSheet.addMixinRule(styleDecl.styleSourceId);
            rule.deleteDeclaration(toDeclarationParams(styleDecl));
          }
          continue;
        }
        effectivePrevStylesSet.add(styleDecl);
      }
      prevPureReducedMotionBreakpointIds = pureReducedMotionBreakpointIds;
    }
    const { addedStyles, deletedStyles, nextPrevStylesSet } = computeStylesDiff(
      {
        styles,
        transformValue,
        prevStylesSet: effectivePrevStylesSet,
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
      if (
        isKeyframesStyleDecl(styleDecl) ||
        isExplicitReducedMotionStyleDecl(
          styleDecl,
          pureReducedMotionBreakpointIds
        )
      ) {
        continue;
      }
      const rule = userSheet.addMixinRule(styleDecl.styleSourceId);
      rule.deleteDeclaration(toDeclarationParams(styleDecl));
    }
    for (const styleDecl of addedStyles) {
      if ($styleSources.get().get(styleDecl.styleSourceId)?.type === "tag") {
        continue;
      }
      if (
        isKeyframesStyleDecl(styleDecl) ||
        isExplicitReducedMotionStyleDecl(
          styleDecl,
          pureReducedMotionBreakpointIds
        )
      ) {
        continue;
      }
      const rule = userSheet.addMixinRule(styleDecl.styleSourceId);
      rule.setDeclaration({
        ...toDeclarationParams(styleDecl),
        value: toVarValue(styleDecl, transformValue),
      });
    }
    renderUserSheetInTheNextFrame();
  });

  // keep userSheet @keyframes in sync with persisted and ephemeral styles
  let initializedUserKeyframes = false;
  let prevUserKeyframes = new Map<string, StyleDecl>();
  let prevRootOrder: string[] = [];
  let prevHadEphemeralKeyframes = false;
  const unsubscribeUserKeyframes = computed(
    [
      $pureReducedMotionBreakpointIds,
      $styles,
      $keyframesEphemeralStyles,
      $styleSources,
      $styleSourceSelections,
      $keyframesEphemeralInstanceId,
    ],
    (
      pureReducedMotionBreakpointIds,
      styles,
      ephemeralStyles,
      styleSources,
      styleSourceSelections,
      selectedInstanceId
    ) => ({
      pureReducedMotionBreakpointIds,
      styles,
      ephemeralStyles,
      styleSources,
      styleSourceSelections,
      selectedInstanceId,
    })
  ).subscribe(
    ({
      pureReducedMotionBreakpointIds,
      styles,
      ephemeralStyles,
      styleSources,
      styleSourceSelections,
      selectedInstanceId,
    }) => {
      const { mergedKeyframes, effectiveRootOrder, hasEphemeralKeyframes } =
        collectRootKeyframes({
          styles: styles.values(),
          ephemeralStyles,
          styleSources,
          styleSourceSelections,
          selectedInstanceId,
          includeBreakpoint: (breakpointId) =>
            pureReducedMotionBreakpointIds.has(breakpointId) === false,
        });

      const orderUnchanged =
        effectiveRootOrder.length === prevRootOrder.length &&
        effectiveRootOrder.every((id, index) => id === prevRootOrder[index]);
      let keyframesUnchanged =
        orderUnchanged && mergedKeyframes.size === prevUserKeyframes.size;
      if (keyframesUnchanged) {
        for (const [key, decl] of mergedKeyframes) {
          if (prevUserKeyframes.get(key) !== decl) {
            keyframesUnchanged = false;
            break;
          }
        }
      }
      if (initializedUserKeyframes && keyframesUnchanged) {
        return;
      }

      initializedUserKeyframes = true;
      const renderImmediately =
        hasEphemeralKeyframes || prevHadEphemeralKeyframes;
      prevUserKeyframes = mergedKeyframes;
      prevRootOrder = effectiveRootOrder;
      prevHadEphemeralKeyframes = hasEphemeralKeyframes;

      userSheet.clearKeyframesRules();
      addKeyframesRules({
        sheet: userSheet,
        styles: mergedKeyframes.values(),
        rootStyleSourceOrder: effectiveRootOrder,
      });
      if (renderImmediately) {
        userSheet.setTransformer($transformValue.get());
        userSheet.render();
      } else {
        renderUserSheetInTheNextFrame();
      }
    }
  );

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
    if (unsubscribed) {
      return;
    }
    unsubscribed = true;
    activeStylesSubscriptions = Math.max(0, activeStylesSubscriptions - 1);
    unsubscribeBreakpoints();
    unsubscribeStyles();
    unsubscribeUserKeyframes();
    unsubscribeStyleSourceSelections();
    unsubscribeTagStyles();
    unsubscribeReducedMotionStyles();
    unsubscribeExplicitReducedMotionUserStyles();
    unsubscribeDescendantSelectors();
    unsubscribeTransformValue();
    cancelScheduledRender();
    if (activeStylesSubscriptions === 0) {
      tagStyleSheet.clear();
      tagStyleSheet.render();
      tagReducedMotionSheet.clear();
      tagReducedMotionSheet.render();
      tagExplicitReducedMotionSheet.clear();
      tagExplicitReducedMotionSheet.render();
      userSheet.clear();
      userSheet.render();
      userReducedMotionSheet.clear();
      userReducedMotionSheet.render();
      userExplicitReducedMotionSheet.clear();
      userExplicitReducedMotionSheet.render();
    }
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
    unsubscribeEphemeralStyle();
    unsubscribeStateStyles();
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
        ? selectedInstance.id === ROOT_INSTANCE_ID
          ? "html"
          : instanceTags.get(selectedInstance.id)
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
  const suffix = validation.success
    ? `${validation.pseudoElement}${validation.descendant}`
    : "";
  return shouldSimulateState(elementState)
    ? `:where(${selector}):is(${tag}, ${tag}${elementState})${suffix}`
    : `${tag}:where(${selector})${validation.success ? suffix : getStatePreviewSelector(state)}`;
};

const getInstanceStatePreviewSelector = (selector: string, state: string) => {
  if (state.startsWith(" ")) {
    return `:where(${selector})${state}`;
  }
  const validation = validateSelector(state);
  const elementState = validation.success ? validation.scopedState : state;
  const suffix = validation.success
    ? `${validation.pseudoElement}${validation.descendant}`
    : "";
  if (shouldSimulateState(elementState)) {
    return `${selector}:is(*, ${elementState})${suffix}`;
  }
  return `${selector}${validation.success ? suffix : getStatePreviewSelector(state)}`;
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
  tagSheet,
  tagExplicitReducedMotionSheet,
  sheet,
  explicitReducedMotionSheet,
  selectedBreakpoint,
  transformValue,
  toStyleValue,
}: {
  instanceStyles: ReturnType<typeof $instanceStyles.get>;
  tagSheet?: StyleSheetRegular;
  tagExplicitReducedMotionSheet?: StyleSheetRegular;
  sheet: StyleSheetRegular;
  explicitReducedMotionSheet?: StyleSheetRegular;
  selectedBreakpoint?: Breakpoint;
  transformValue: TransformValue;
  toStyleValue: (
    styleDecl: StyleDecl,
    transformValue: TransformValue
  ) => StyleValue;
}) => {
  const effectiveTagSheet = tagSheet ?? sheet;
  const effectiveTagExplicitReducedMotionSheet =
    tagExplicitReducedMotionSheet ?? explicitReducedMotionSheet;
  const sheets = new Set<StyleSheetRegular>([effectiveTagSheet, sheet]);
  if (effectiveTagExplicitReducedMotionSheet !== undefined) {
    sheets.add(effectiveTagExplicitReducedMotionSheet);
  }
  if (explicitReducedMotionSheet !== undefined) {
    sheets.add(explicitReducedMotionSheet);
  }
  for (const target of sheets) {
    target.clear();
  }
  if (instanceStyles === undefined) {
    for (const target of sheets) {
      target.render();
    }
    return;
  }
  const { instanceId, selectedState, breakpoints, styles } = instanceStyles;
  const pureReducedMotionBreakpointIds =
    getPureReducedMotionBreakpointIds(breakpoints);
  const mediaRules = simulateConditionBreakpoints({
    breakpoints,
    selectedBreakpoint,
  });
  for (const [breakpointId, options] of mediaRules) {
    effectiveTagSheet.addMediaRule(breakpointId, options);
    sheet.addMediaRule(breakpointId, options);
    if (pureReducedMotionBreakpointIds.has(breakpointId)) {
      if (effectiveTagExplicitReducedMotionSheet !== undefined) {
        effectiveTagExplicitReducedMotionSheet.addMediaRule(
          breakpointId,
          options
        );
      }
      if (explicitReducedMotionSheet !== undefined) {
        explicitReducedMotionSheet.addMediaRule(breakpointId, options);
      }
    }
  }
  const selector = getInstanceSelector(instanceId);
  for (const styleDecl of styles) {
    if (isKeyframesStyleDecl(styleDecl)) {
      continue;
    }
    const tag = getTagFromStyleId(styleDecl.styleSourceId);
    const previewSelector = tag
      ? getTagStatePreviewSelector(selector, tag, selectedState)
      : getInstanceStatePreviewSelector(selector, selectedState);
    const isExplicitReducedMotion = isExplicitReducedMotionStyleDecl(
      styleDecl,
      pureReducedMotionBreakpointIds
    );
    const targetSheet = tag
      ? isExplicitReducedMotion &&
        effectiveTagExplicitReducedMotionSheet !== undefined
        ? effectiveTagExplicitReducedMotionSheet
        : effectiveTagSheet
      : isExplicitReducedMotion && explicitReducedMotionSheet !== undefined
        ? explicitReducedMotionSheet
        : sheet;
    const rule = targetSheet.addNestingRule(previewSelector);
    rule.setDeclaration({
      breakpoint: styleDecl.breakpointId,
      selector: "",
      property: styleDecl.property,
      value: toStyleValue(styleDecl, transformValue),
    });
  }
  for (const target of sheets) {
    target.setTransformer(transformValue);
    target.render();
  }
};

const renderStateReducedMotionStyles = ({
  instanceStyles,
  reducedMotionIndex,
  ephemeralStyles,
  styleSources,
  tagSheet,
  sheet,
  selectedCondition,
}: {
  instanceStyles: ReturnType<typeof $instanceStyles.get>;
  reducedMotionIndex: ReducedMotionIndex;
  ephemeralStyles: readonly StyleDecl[];
  styleSources: ReadonlyMap<string, StyleSource>;
  tagSheet: StyleSheetRegular;
  sheet: StyleSheetRegular;
  selectedCondition: string | undefined;
}) => {
  tagSheet.clear();
  sheet.clear();
  if (instanceStyles === undefined) {
    tagSheet.render();
    sheet.render();
    return;
  }
  const { instanceId, selectedState } = instanceStyles;
  const baseSelectionValues =
    $styleSourceSelections.get().get(instanceId)?.values ?? [];
  const selectionValues = appendUniqueStyleSourceIds(
    baseSelectionValues,
    getEphemeralNonTagStyleSourceIds(ephemeralStyles, styleSources)
  );
  const instanceTag =
    instanceId === ROOT_INSTANCE_ID
      ? "html"
      : $instanceTags.get().get(instanceId);
  const tagStyleSourceId =
    $temporaryTagStyleId.get() ??
    (instanceTag !== undefined
      ? reducedMotionIndex.tagStyleIdByTag.get(instanceTag)
      : undefined);
  const instanceStates = getInstanceReducedMotionStates({
    index: reducedMotionIndex,
    styleSourceIds: selectionValues,
  });
  const tagReducedMotionStates =
    tagStyleSourceId !== undefined
      ? getInstanceReducedMotionStates({
          index: reducedMotionIndex,
          styleSourceIds: [tagStyleSourceId],
        })
      : [];

  const instanceShouldDisable = instanceStates.includes(selectedState);
  const tagShouldDisable = tagReducedMotionStates.includes(selectedState);
  if (instanceShouldDisable === false && tagShouldDisable === false) {
    tagSheet.render();
    sheet.render();
    return;
  }
  const mediaOptions = getReducedMotionMediaRuleOptions(
    selectedCondition === undefined
      ? undefined
      : { condition: selectedCondition }
  );
  const selector = getInstanceSelector(instanceId);
  if (tagShouldDisable) {
    const tag =
      tagStyleSourceId !== undefined
        ? (getTagFromStyleId(tagStyleSourceId) ?? instanceTag)
        : instanceTag;
    const tagPreviewSelector = tag
      ? getTagStatePreviewSelector(selector, tag, selectedState)
      : getInstanceStatePreviewSelector(selector, selectedState);
    tagSheet.addMediaRule(REDUCED_MOTION_BREAKPOINT_ID, mediaOptions);
    addReducedMotionNoneRule(tagSheet, tagPreviewSelector, [""]);
  }
  if (instanceShouldDisable) {
    sheet.addMediaRule(REDUCED_MOTION_BREAKPOINT_ID, mediaOptions);
    addReducedMotionNoneRule(
      sheet,
      getInstanceStatePreviewSelector(selector, selectedState),
      [""]
    );
  }
  tagSheet.render();
  sheet.render();
};

let activeStateStylesSubscriptions = 0;

/**
 * render currently selected state styles as stateless
 * in separate sheet and clear when state is not selected
 */
const subscribeStateStyles = () => {
  activeStateStylesSubscriptions += 1;
  const unsubscribeState = computed(
    [$instanceStyles, $selectedBreakpoint],
    (instanceStyles, selectedBreakpoint) => ({
      instanceStyles,
      selectedBreakpoint,
    })
  ).subscribe(({ instanceStyles, selectedBreakpoint }) => {
    renderStateStyles({
      instanceStyles,
      tagSheet: tagStateSheet,
      tagExplicitReducedMotionSheet: tagStateExplicitReducedMotionSheet,
      sheet: stateSheet,
      explicitReducedMotionSheet: stateExplicitReducedMotionSheet,
      selectedBreakpoint,
      transformValue: $transformValue.get(),
      toStyleValue: (styleDecl, transformValue) =>
        toVarValue(styleDecl, transformValue),
    });
  });
  let hadInstanceStyles: boolean | undefined;
  const unsubscribeReducedMotion = computed(
    [
      $instanceStyles,
      $canvasReducedMotionIndex,
      $selectedBreakpointCondition,
      $styleSources,
      $reducedMotionEphemeralStyles,
    ],
    (
      instanceStyles,
      reducedMotionIndex,
      selectedCondition,
      styleSources,
      ephemeralStyles
    ) => ({
      instanceStyles,
      reducedMotionIndex,
      selectedCondition,
      styleSources,
      ephemeralStyles,
    })
  ).subscribe(
    ({
      instanceStyles,
      reducedMotionIndex,
      selectedCondition,
      styleSources,
      ephemeralStyles,
    }) => {
      if (instanceStyles === undefined) {
        if (hadInstanceStyles === false) {
          return;
        }
        hadInstanceStyles = false;
      } else {
        hadInstanceStyles = true;
      }
      renderStateReducedMotionStyles({
        instanceStyles,
        reducedMotionIndex,
        ephemeralStyles,
        styleSources,
        tagSheet: tagStateReducedMotionSheet,
        sheet: stateReducedMotionSheet,
        selectedCondition,
      });
    }
  );
  let unsubscribed = false;
  return () => {
    if (unsubscribed) {
      return;
    }
    unsubscribed = true;
    activeStateStylesSubscriptions = Math.max(
      0,
      activeStateStylesSubscriptions - 1
    );
    unsubscribeState();
    unsubscribeReducedMotion();
    if (activeStateStylesSubscriptions === 0) {
      clearStateSheets();
    }
  };
};

type StateSheetKey =
  | "tagState"
  | "tagStateExplicitReducedMotion"
  | "state"
  | "stateExplicitReducedMotion";

const getStateSheetByKey = (key: StateSheetKey): StyleSheetRegular => {
  switch (key) {
    case "tagState":
      return tagStateSheet;
    case "tagStateExplicitReducedMotion":
      return tagStateExplicitReducedMotionSheet;
    case "state":
      return stateSheet;
    case "stateExplicitReducedMotion":
      return stateExplicitReducedMotionSheet;
  }
};

type AppliedEphemeralDeclaration = {
  styleDecl: StyleDecl;
  elements: HTMLElement[];
  instanceId: string;
  userSheetApplied: boolean;
  stateSheetTarget?: {
    sheet: StateSheetKey;
    previewSelector: string;
    value: StyleValue;
  };
};

const findPersistedUserStyleDecl = (
  target: Pick<
    StyleDecl,
    "styleSourceId" | "breakpointId" | "state" | "property"
  >,
  styles: ReadonlyMap<string, StyleDecl>,
  styleSources: ReadonlyMap<string, StyleSource>,
  pureReducedMotionBreakpointIds: ReadonlySet<string>
): StyleDecl | undefined => {
  if (
    isKeyframesProperty(target.property) ||
    styleSources.get(target.styleSourceId)?.type === "tag" ||
    isExplicitReducedMotionStyleDecl(target, pureReducedMotionBreakpointIds)
  ) {
    return undefined;
  }
  const exact = styles.get(getStyleDeclKey(target));
  if (exact !== undefined && isKeyframesStyleDecl(exact) === false) {
    return exact;
  }
  const targetProperty = hyphenateProperty(target.property);
  const targetState = target.state ?? "";
  for (const styleDecl of styles.values()) {
    if (
      styleDecl.styleSourceId === target.styleSourceId &&
      styleDecl.breakpointId === target.breakpointId &&
      (styleDecl.state ?? "") === targetState &&
      isNonKeyframesStyleDecl(styleDecl) &&
      hyphenateProperty(styleDecl.property) === targetProperty
    ) {
      return styleDecl;
    }
  }
  return undefined;
};

// Shared state for the single active ephemeral style subscription lifecycle (0->1 to 1->0).
const appliedEphemeralDeclarations = new Map<
  string,
  AppliedEphemeralDeclaration
>();
let isInertApplied = false;
let unsubscribeSharedEphemeralStyles: (() => void) | undefined;

const clearEphemeralDeclaration = (
  styleDecl: StyleDecl,
  elements: HTMLElement[],
  activeDocumentProperties?: ReadonlySet<string>,
  activeElementProperties?: ReadonlyMap<HTMLElement, ReadonlySet<string>>
) => {
  const property = getEphemeralProperty(styleDecl);
  if (activeDocumentProperties?.has(property) !== true) {
    document.documentElement.style.removeProperty(property);
  }
  for (const element of elements) {
    if (activeElementProperties?.get(element)?.has(property) !== true) {
      element.style.removeProperty(property);
    }
  }
};

const cleanupUserSheetDeclaration = (
  styleDecl: StyleDecl,
  transformValue: TransformValue,
  pureReducedMotionBreakpointIds: ReadonlySet<string>
) => {
  const persisted = findPersistedUserStyleDecl(
    styleDecl,
    $styles.get(),
    $styleSources.get(),
    pureReducedMotionBreakpointIds
  );
  const mixinRule = userSheet.addMixinRule(styleDecl.styleSourceId);
  if (persisted !== undefined) {
    mixinRule.setDeclaration({
      ...toDeclarationParams(persisted),
      value: toVarValue(persisted, transformValue),
    });
  } else {
    mixinRule.deleteDeclaration(toDeclarationParams(styleDecl));
  }
};

const reconcileUserSheetMixins = (instanceId: string) => {
  const persistedMixins =
    $styleSourceSelections.get().get(instanceId)?.values ?? [];
  const nextMixins = [...persistedMixins];
  for (const entry of appliedEphemeralDeclarations.values()) {
    if (
      entry.userSheetApplied &&
      entry.instanceId === instanceId &&
      nextMixins.includes(entry.styleDecl.styleSourceId) === false
    ) {
      nextMixins.push(entry.styleDecl.styleSourceId);
    }
  }
  const rule = userSheet.addNestingRule(getInstanceSelector(instanceId));
  rule.applyMixins(nextMixins);
};

const resetAppliedEphemeralStyles = ({
  transformValue,
  pureReducedMotionBreakpointIds,
  renderUserSheet,
  renderStateSheets,
  alwaysRenderSheets = false,
}: {
  transformValue: TransformValue;
  pureReducedMotionBreakpointIds: ReadonlySet<string>;
  renderUserSheet: boolean;
  renderStateSheets: boolean;
  alwaysRenderSheets?: boolean;
}) => {
  canvasApi.resetInert();
  isInertApplied = false;

  const affectedUserInstanceIds = new Set<string>();
  let hadStateSheetTargets = false;
  for (const entry of appliedEphemeralDeclarations.values()) {
    clearEphemeralDeclaration(entry.styleDecl, entry.elements);
    if (renderUserSheet && entry.userSheetApplied) {
      cleanupUserSheetDeclaration(
        entry.styleDecl,
        transformValue,
        pureReducedMotionBreakpointIds
      );
      affectedUserInstanceIds.add(entry.instanceId);
    }
    if (entry.stateSheetTarget !== undefined) {
      hadStateSheetTargets = true;
    }
  }
  appliedEphemeralDeclarations.clear();
  if (renderUserSheet) {
    for (const affectedInstanceId of affectedUserInstanceIds) {
      reconcileUserSheetMixins(affectedInstanceId);
    }
    if (affectedUserInstanceIds.size > 0 || alwaysRenderSheets) {
      userSheet.setTransformer(transformValue);
      userSheet.render();
    }
  }
  if (renderStateSheets && (hadStateSheetTargets || alwaysRenderSheets)) {
    renderStateStyles({
      instanceStyles: $instanceStyles.get(),
      tagSheet: tagStateSheet,
      tagExplicitReducedMotionSheet: tagStateExplicitReducedMotionSheet,
      sheet: stateSheet,
      explicitReducedMotionSheet: stateExplicitReducedMotionSheet,
      selectedBreakpoint: $selectedBreakpoint.get(),
      transformValue,
      toStyleValue: (styleDecl, currentTransformValue) =>
        toVarValue(styleDecl, currentTransformValue),
    });
  } else if (renderStateSheets === false && hadStateSheetTargets) {
    clearStateSheets();
  }
};

const applyEphemeralStyles = (ephemeralStyles: readonly StyleDecl[]) => {
  const instance = $selectedInstance.get();
  const instanceSelector = $selectedInstanceSelector.get();
  const transformValue = $transformValue.get();
  const pureReducedMotionBreakpointIds = $pureReducedMotionBreakpointIds.get();

  // reset ephemeral styles (even if selection cleared before reset)
  if (ephemeralStyles.length === 0) {
    if (
      (instance === undefined || instanceSelector === undefined) &&
      appliedEphemeralDeclarations.size === 0 &&
      isInertApplied === false
    ) {
      return;
    }
    resetAppliedEphemeralStyles({
      transformValue,
      pureReducedMotionBreakpointIds,
      renderUserSheet: activeStylesSubscriptions > 0,
      renderStateSheets: activeStateStylesSubscriptions > 0,
      alwaysRenderSheets: true,
    });
    return;
  }

  if (instance === undefined || instanceSelector === undefined) {
    return;
  }

  // add ephemeral styles
  canvasApi.setInert();
  isInertApplied = true;
  const selector = getInstanceSelector(instance.id);
  const canRenderUserSheet = activeStylesSubscriptions > 0;
  const canRenderStateSheets = activeStateStylesSubscriptions > 0;
  let userSheetUpdated = false;
  const updatedStateSheets = new Set<StateSheetKey>();
  const affectedUserInstanceIds = new Set<string>();
  let rebuildStateSheets = false;
  const nextEphemeralDeclarationKeys = new Set<string>();
  const styleSources = $styleSources.get();
  for (const styleDecl of ephemeralStyles) {
    const tag = resolveTagFromStyleSourceId(
      styleDecl.styleSourceId,
      styleSources
    );
    const isTagStyle = tag !== undefined;
    if (isNonKeyframesStyleDecl(styleDecl) === false) {
      continue;
    }
    const property = getEphemeralProperty(styleDecl);
    const serializedValue = toValue(styleDecl.value, transformValue);
    // update custom property
    document.documentElement.style.setProperty(property, serializedValue);

    // We need to apply the custom property to the selected element as well.
    // Otherwise, variables defined on it will not be visible on documentElement.
    const elements = getAllElementsByInstanceSelector(instanceSelector);
    const nextElementsSet = new Set(elements);
    for (const element of elements) {
      element.style.setProperty(property, serializedValue);
    }

    // Lazily add a rule to the user stylesheet (it might not be created yet if no styles have been added to the instance property).
    const styleDeclKey = getStyleDeclKey(styleDecl);
    nextEphemeralDeclarationKeys.add(styleDeclKey);
    const existingEntry = appliedEphemeralDeclarations.get(styleDeclKey);
    if (existingEntry !== undefined) {
      for (const oldElement of existingEntry.elements) {
        if (nextElementsSet.has(oldElement) === false) {
          oldElement.style.removeProperty(property);
        }
      }
      if (existingEntry.instanceId === instance.id) {
        appliedEphemeralDeclarations.set(styleDeclKey, {
          ...existingEntry,
          styleDecl,
          elements,
        });
        continue;
      }
      if (canRenderUserSheet && existingEntry.userSheetApplied) {
        affectedUserInstanceIds.add(existingEntry.instanceId);
        userSheetUpdated = true;
      }
      if (existingEntry.stateSheetTarget !== undefined) {
        rebuildStateSheets = true;
      }
    }

    // Use the actual style value as a fallback (non-ephemeral); see the "Lazy" comment above.
    const computedStyleDecl = createComputedStyleDeclStore(
      hyphenateProperty(styleDecl.property)
    ).get();

    const value = toVarValue(
      styleDecl,
      transformValue,
      computedStyleDecl.cascadedValue
    );

    const isExplicitReducedMotion = isExplicitReducedMotionStyleDecl(
      styleDecl,
      pureReducedMotionBreakpointIds
    );
    let userSheetApplied = false;
    if (canRenderUserSheet && !isTagStyle && !isExplicitReducedMotion) {
      const rule = userSheet.addNestingRule(selector);
      const mixinRule = userSheet.addMixinRule(styleDecl.styleSourceId);
      mixinRule.setDeclaration({
        ...toDeclarationParams(styleDecl),
        value,
      });
      rule.addMixin(styleDecl.styleSourceId);
      userSheetApplied = true;
      userSheetUpdated = true;
    }

    // When editing state styles (e.g., :hover), also render var() in state sheets
    // so ephemeral updates are visible in the state preview
    let stateSheetTarget: AppliedEphemeralDeclaration["stateSheetTarget"];
    if (
      canRenderStateSheets &&
      styleDecl.state !== undefined &&
      shouldRenderEphemeralTagState(
        styleDecl,
        isTagStyle,
        computedStyleDecl.source
      )
    ) {
      const previewSelector = tag
        ? getTagStatePreviewSelector(selector, tag, styleDecl.state)
        : getInstanceStatePreviewSelector(selector, styleDecl.state);
      const stateSheetKey: StateSheetKey = tag
        ? isExplicitReducedMotion
          ? "tagStateExplicitReducedMotion"
          : "tagState"
        : isExplicitReducedMotion
          ? "stateExplicitReducedMotion"
          : "state";
      const targetStateSheet = getStateSheetByKey(stateSheetKey);
      const stateRule = targetStateSheet.addNestingRule(previewSelector);
      stateRule.setDeclaration({
        breakpoint: styleDecl.breakpointId,
        selector: "",
        property: styleDecl.property,
        value,
      });
      stateSheetTarget = {
        sheet: stateSheetKey,
        previewSelector,
        value,
      };
      updatedStateSheets.add(stateSheetKey);
    }
    appliedEphemeralDeclarations.set(styleDeclKey, {
      styleDecl,
      elements,
      instanceId: instance.id,
      userSheetApplied,
      stateSheetTarget,
    });
  }
  const staleEntries: Array<[string, AppliedEphemeralDeclaration]> = [];
  for (const [key, entry] of appliedEphemeralDeclarations) {
    if (nextEphemeralDeclarationKeys.has(key) === false) {
      staleEntries.push([key, entry]);
    }
  }
  if (staleEntries.length > 0) {
    for (const [key] of staleEntries) {
      appliedEphemeralDeclarations.delete(key);
    }
    const activeDocumentProperties = new Set<string>();
    const activeElementProperties = new Map<HTMLElement, Set<string>>();
    for (const entry of appliedEphemeralDeclarations.values()) {
      const property = getEphemeralProperty(entry.styleDecl);
      activeDocumentProperties.add(property);
      for (const element of entry.elements) {
        let properties = activeElementProperties.get(element);
        if (properties === undefined) {
          properties = new Set<string>();
          activeElementProperties.set(element, properties);
        }
        properties.add(property);
      }
    }
    for (const [, entry] of staleEntries) {
      clearEphemeralDeclaration(
        entry.styleDecl,
        entry.elements,
        activeDocumentProperties,
        activeElementProperties
      );
      if (canRenderUserSheet && entry.userSheetApplied) {
        cleanupUserSheetDeclaration(
          entry.styleDecl,
          transformValue,
          pureReducedMotionBreakpointIds
        );
        affectedUserInstanceIds.add(entry.instanceId);
        userSheetUpdated = true;
      }
      if (entry.stateSheetTarget !== undefined) {
        rebuildStateSheets = true;
      }
    }
  }
  if (canRenderUserSheet) {
    for (const affectedInstanceId of affectedUserInstanceIds) {
      reconcileUserSheetMixins(affectedInstanceId);
    }
  }
  if (rebuildStateSheets) {
    if (canRenderStateSheets) {
      const instanceStyles = $instanceStyles.get();
      renderStateStyles({
        instanceStyles,
        tagSheet: tagStateSheet,
        tagExplicitReducedMotionSheet: tagStateExplicitReducedMotionSheet,
        sheet: stateSheet,
        explicitReducedMotionSheet: stateExplicitReducedMotionSheet,
        selectedBreakpoint: $selectedBreakpoint.get(),
        transformValue,
        toStyleValue: (styleDecl, currentTransformValue) =>
          toVarValue(styleDecl, currentTransformValue),
      });
      updatedStateSheets.clear();
      if (instanceStyles !== undefined) {
        for (const entry of appliedEphemeralDeclarations.values()) {
          if (entry.stateSheetTarget === undefined) {
            continue;
          }
          const targetStateSheet = getStateSheetByKey(
            entry.stateSheetTarget.sheet
          );
          const stateRule = targetStateSheet.addNestingRule(
            entry.stateSheetTarget.previewSelector
          );
          stateRule.setDeclaration({
            breakpoint: entry.styleDecl.breakpointId,
            selector: "",
            property: entry.styleDecl.property,
            value: entry.stateSheetTarget.value,
          });
          updatedStateSheets.add(entry.stateSheetTarget.sheet);
        }
      }
    } else {
      for (const entry of appliedEphemeralDeclarations.values()) {
        entry.stateSheetTarget = undefined;
      }
      updatedStateSheets.clear();
      clearStateSheets();
    }
  }
  // avoid stylesheet rerendering on every ephemeral update
  if (canRenderUserSheet && userSheetUpdated) {
    userSheet.setTransformer(transformValue);
    userSheet.render();
  }
  if (canRenderStateSheets) {
    for (const key of updatedStateSheets) {
      const targetSheet = getStateSheetByKey(key);
      targetSheet.setTransformer(transformValue);
      targetSheet.render();
    }
  }
};

const subscribeEphemeralStyle = () => {
  const prevActiveSubscriptions = $activeEphemeralStyleSubscriptions.get();
  $activeEphemeralStyleSubscriptions.set(prevActiveSubscriptions + 1);
  if (prevActiveSubscriptions === 0) {
    unsubscribeSharedEphemeralStyles =
      $ephemeralStyles.subscribe(applyEphemeralStyles);
  }

  let unsubscribed = false;
  return () => {
    if (unsubscribed) {
      return;
    }
    unsubscribed = true;
    const nextActiveEphemeralSubscriptions = Math.max(
      0,
      $activeEphemeralStyleSubscriptions.get() - 1
    );
    if (nextActiveEphemeralSubscriptions > 0) {
      $activeEphemeralStyleSubscriptions.set(nextActiveEphemeralSubscriptions);
      return;
    }
    unsubscribeSharedEphemeralStyles?.();
    unsubscribeSharedEphemeralStyles = undefined;
    $activeEphemeralStyleSubscriptions.set(0);
    if (appliedEphemeralDeclarations.size === 0 && isInertApplied === false) {
      return;
    }
    const transformValue = $transformValue.get();
    const pureReducedMotionBreakpointIds =
      $pureReducedMotionBreakpointIds.get();
    resetAppliedEphemeralStyles({
      transformValue,
      pureReducedMotionBreakpointIds,
      renderUserSheet: activeStylesSubscriptions > 0,
      renderStateSheets: activeStateStylesSubscriptions > 0,
    });
  };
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
  getReducedMotionMediaRuleOptions,
  userReducedMotionSheet,
  userExplicitReducedMotionSheet,
  tagReducedMotionSheet,
  tagExplicitReducedMotionSheet,
  tagStateSheet,
  tagStateReducedMotionSheet,
  tagStateExplicitReducedMotionSheet,
  stateSheet,
  stateReducedMotionSheet,
  stateExplicitReducedMotionSheet,
};
