import { atom, onStart, onStop } from "nanostores";
import { shallowEqual } from "shallow-equal";
import { idAttribute } from "@webstudio-is/react-sdk";
import {
  AnimationGroupContext,
  type AnimationValues,
} from "@webstudio-is/sdk-components-react/player-progress";
import {
  getAnimationProgress,
  observeProgress,
} from "./shared/animation-progress";
import { observe } from "./shared/observe";
import { camelCase } from "change-case";
import {
  Children,
  forwardRef,
  Suspense,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ElementRef,
} from "react";
import { ErrorBoundary } from "react-error-boundary";
import {
  calcKeyframeOffsets,
  formatKeyframeOffset,
  toValue,
} from "@webstudio-is/css-engine/runtime";
import type {
  AnimationAction,
  AnimationKeyframe,
  DurationUnitValue,
  GlobalKeyframesMap,
  InsetUnitValue,
  RangeUnitValue,
  ScrollNamedRange,
  ViewNamedRange,
} from "@webstudio-is/sdk";
import {
  animationCanPlayOnCanvasProperty,
  createAnimationBreakpointMatcher,
  getAnimationEntryIndex,
  resolveAnimationIterations,
  type RuntimeBreakpoint,
} from "@webstudio-is/sdk/runtime";
import { ClientOnly, ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import { PolyfillLoader, isPolyfillRequired } from "./shared/scroll-polyfill";
import { DebugDelayLoader } from "./shared/debug-delay-loader";
import {
  escapeCssSpecifier,
  convertToSupportedRangeUnit,
  evaluateCssExpression,
  splitOutsideBrackets,
} from "./shared/css-utils";
import {
  findKeyframeStylesAtOffset,
  findKeyframeStylesWithZeroOffset,
  getInitialAnimationProgress,
} from "./shared/keyframes";
import {
  getSelfOrStickyAncestorParent,
  getSourceElement,
  getSubjectElement,
} from "./shared/scroll";
import { DebugAnimation } from "./debug-animation";

import {
  getProxySubjectId,
  getProxySampleId,
  isProxySample,
  isProxySubjectOnly,
  noInitialAnimationAttribute,
} from "./shared/proxy-helpers";
import {
  getBreakpointMediaQuery,
  isReducedMotionBreakpoint,
  orderRuntimeBreakpoints,
  useMatchingBreakpoints,
} from "./shared/breakpoints";
import { useMemo } from "react";
import { extractCssProperties } from "./shared/extract-css-properties";
import { StyleUpdateFix } from "./shared/style-update-fix";
import { createMemoizedTimeline } from "./shared/memoized-timeline";
import {
  isDurationEventAnimation,
  markAnimationAsDurationEvent,
} from "./shared/is-duration-fix";
import { smoothScrollAnimation } from "./shared/smooth-scroll-animation";

const componentAttributeId = `data-ws-animate-id`;

const createSelector = (id: string) => `[${componentAttributeId}="${id}"]`;

/**
 * `AnimateChildren` can be composed through a direct parent-child relationship,
 * even if `AnimateChildren` itself is not animatable.
 *
 * Example:
 * ```
 * AnimateChildren(Move)
 * ├── Box  <- This Box is moved
 * ├── AnimateChildren(Rotate)
 *       ├── Box  <- This Box is both moved and rotated
 * ```
 *
 * `maxComposableLevel` defines the maximum depth allowed for this type of composition.
 *
 * This is mostly an edge case, as compositions without a direct child-parent
 * relationship work by default.
 *
 * The idea is to include children of `AnimateChildren` in the main selector:
 * ```
 * [data-ws-animate-id={id}] > :not([data-ws-animate-id]), [data-ws-animate-id={id}] > [data-ws-animate-id] > :not([data-ws-animate-id])
 * ```
 */
const createChildrenSelector = (
  id: string,
  excludeNoInitialAnimation: boolean = false,
  maxComposableLevel: number = 5
) => {
  const childSelector = excludeNoInitialAnimation
    ? `:not(:is([${componentAttributeId}], [${noInitialAnimationAttribute}]))`
    : `:not(:is([${componentAttributeId}]))`;

  const selector = [createSelector(id), childSelector];
  const result = [];

  for (let i = 0; i < maxComposableLevel; ++i) {
    result.push(selector.join(" > "));
    selector.splice(1, 0, `[${componentAttributeId}]`);
  }

  return result.join(", ");
};

const getCustomPropertyValue = (
  element: HTMLElement,
  computedStyle: CSSStyleDeclaration,
  varName: string
): string | undefined => {
  if (!varName.startsWith("--")) {
    return undefined;
  }
  const value = computedStyle.getPropertyValue(varName);
  if (value !== "") {
    return value;
  }
  // Distinguish a set-but-empty custom property (e.g. `--empty: ;`) from an
  // unset or guaranteed-invalid/cyclic property without mutating inline styles
  // when CSS Typed OM (`computedStyleMap`) is available.
  if (
    typeof element.computedStyleMap === "function" &&
    element.computedStyleMap().has(varName)
  ) {
    return "";
  }
  return undefined;
};

const resolveRangeOrInsetValue = (
  value: RangeUnitValue,
  label: "range" | "inset",
  element: HTMLElement,
  computedStyle: CSSStyleDeclaration,
  index: number,
  total: number
): string | undefined => {
  const elementFontSize = parseFloat(computedStyle.fontSize);

  const newValue: RangeUnitValue =
    value.type === "var"
      ? { type: "unparsed", value: toValue(value) }
      : { ...value };

  if (newValue.type === "unparsed") {
    const resolved = evaluateCssExpression(newValue.value, (varName) => {
      // sibling-index() and sibling-count()
      if (varName === "--index" || varName === "sibling-index()") {
        return `${index}`;
      }

      if (varName === "--total" || varName === "sibling-count()") {
        return `${total}`;
      }

      return getCustomPropertyValue(element, computedStyle, varName);
    });
    if (resolved === undefined) {
      console.warn(`Invalid ${label} value "${newValue.value}"`);
      return undefined;
    }
    newValue.value = resolved.trim();
  }

  const convertedValue = toValue(
    convertToSupportedRangeUnit(newValue, { elementFontSize })
  );

  // Use margin as it supports negative values
  if (!CSS.supports("margin-top", convertedValue)) {
    console.warn(`Invalid ${label} value "${convertedValue}"`);
    return undefined;
  }

  return convertedValue;
};

/**
 * Scroll does not support https://drafts.csswg.org/scroll-animations/#named-ranges
 * However, for simplicity and type unification with the view, we will use the names "start" and "end,"
 * which will be transformed as follows:
 * - "start" → `calc(0% + range)`
 * - "end" → `calc(100% - range)`
 */
const getScrollRangeValue = (
  [name, value]: [ScrollNamedRange | ViewNamedRange, RangeUnitValue],
  element: HTMLElement,
  computedStyle: CSSStyleDeclaration,
  index: number,
  total: number
) => {
  const getRangeFallback = () => {
    switch (name) {
      case "start":
        return "0%";
      case "end":
        return "100%";
      default:
        return name;
    }
  };

  const convertedValue = resolveRangeOrInsetValue(
    value,
    "range",
    element,
    computedStyle,
    index,
    total
  );
  if (convertedValue === undefined) {
    return getRangeFallback();
  }

  // See also WAAPI has bug https://issues.chromium.org/issues/40929569#comment9
  // so we are using calc even it it's not needed in some cases
  switch (name) {
    case "start": {
      return `calc(0% + ${convertedValue})`;
    }

    case "end": {
      return `calc(100% - ${convertedValue})`;
    }

    case "contain":
    case "cover":
    case "entry":
    case "exit":
    case "entry-crossing":
    case "exit-crossing":
      return `${name} calc(0% + ${convertedValue})`;

    default:
      name satisfies never;
  }
};

const getInsetValue = (
  insetValue: InsetUnitValue,
  insetType: "start" | "end",
  element: HTMLElement,
  computedStyle: CSSStyleDeclaration,
  index: number,
  total: number
) => {
  let newValue: RangeUnitValue;

  if (insetValue.type === "keyword") {
    // Try parse inset from computed style
    let timelineInsetValue = computedStyle
      .getPropertyValue("view-timeline-inset")
      .trim();

    if (timelineInsetValue === "") {
      timelineInsetValue = computedStyle
        .getPropertyValue("--view-timeline-inset")
        .trim();
    }

    if (timelineInsetValue === "") {
      return insetValue.value;
    }

    const values = splitOutsideBrackets(timelineInsetValue);

    newValue = {
      type: "unparsed",
      value: insetType === "start" ? values[0] : (values[1] ?? values[0]),
    };
  } else {
    newValue = insetValue;
  }

  return (
    resolveRangeOrInsetValue(
      newValue,
      "inset",
      element,
      computedStyle,
      index,
      total
    ) ?? "0%"
  );
};

const getTimeline = (
  action: AnimationAction,
  element: HTMLElement,
  computedStyle: CSSStyleDeclaration,
  index: number,
  total: number,
  proxySubjects: Map<string, HTMLElement>
) => {
  const type = action.type;
  switch (type) {
    case "scroll": {
      const source = getSourceElement(
        action.source ?? "root",
        proxySubjects.get(element.id) ?? element
      );

      if (source === undefined) {
        console.error("Source is not found ", action.source);
        return;
      }

      return new ScrollTimeline({
        source,
        axis: action.axis ?? "block",
      });
    }

    case "view": {
      const subject = action.subject
        ? getSubjectElement(action.subject, element)
        : getSelfOrStickyAncestorParent(
            proxySubjects.get(element.id) ?? element
          );

      if (subject == null) {
        console.error("Subject is not found ", action.subject);
        return;
      }

      const insetStart = getInsetValue(
        action.insetStart ?? { type: "keyword", value: "auto" },
        "start",
        element,
        computedStyle,
        index,
        total
      );
      const insetEnd = getInsetValue(
        action.insetEnd ?? { type: "keyword", value: "auto" },
        "end",
        element,
        computedStyle,
        index,
        total
      );

      return createMemoizedTimeline({
        subject,
        axis: action.axis ?? "block",
        inset: `${insetStart} ${insetEnd}`,
      });
    }

    default:
      (type) satisfies never;
  }
};

const durationToNumber = (
  duration: string | undefined,
  fallback = 1
): number => {
  if (duration === undefined) {
    return fallback;
  }

  const trimmed = duration.trim();
  const parsed = Number.parseFloat(trimmed);

  if (Number.isNaN(parsed)) {
    return fallback;
  }

  if (trimmed.endsWith("ms")) {
    return parsed;
  }

  if (trimmed.endsWith("s")) {
    return parsed * 1000;
  }

  return parsed;
};

const resolveTimeValue = (
  value: DurationUnitValue | undefined,
  element: HTMLElement,
  computedStyle: CSSStyleDeclaration,
  fallback = 1
): number | undefined => {
  if (value === undefined) {
    return undefined;
  }
  return durationToNumber(
    evaluateCssExpression(toValue(value), (varName) =>
      getCustomPropertyValue(element, computedStyle, varName)
    ),
    fallback
  );
};

const createSmoothingDuration = (
  smoothing: DurationUnitValue,
  computedStyle: CSSStyleDeclaration
) => {
  if (smoothing.type === "unit") {
    const duration =
      smoothing.unit === "ms" ? smoothing.value : smoothing.value * 1000;
    return () => duration;
  }
  let previousTime = "";
  let milliseconds = 0;
  return () => {
    const time = computedStyle.getPropertyValue(`--${smoothing.value}`);
    if (time !== previousTime) {
      previousTime = time;
      try {
        // The native or polyfilled Typed OM accepts one time, including calc().
        milliseconds = CSSNumericValue.parse(time).to("ms").value;
      } catch {
        milliseconds = 0;
      }
    }
    return milliseconds;
  };
};

const getAnimationId = (id: string, animationName: string, index: number) => {
  return `${animationName}-=#=-${id}-=#=-${index}`;
};

const getNameFromAninmationId = (id: string) => {
  return id.split("-=#=-")[0];
};

const nonAnimatableTags = new Set(["STYLE", "SCRIPT", "LINK", "META", "TITLE"]);

/**
 * Returns a function you can call exactly like `element.animate(...)`
 * but with a try/catch around it.  If animate throws it will call onError.
 */
const safeAnimate = (
  element: HTMLElement,
  onError: (err: unknown) => void
): ((
  ...args: Parameters<HTMLElement["animate"]>
) => ReturnType<HTMLElement["animate"]> | undefined) => {
  return (...args: Parameters<HTMLElement["animate"]>) => {
    try {
      // TS knows that T["animate"] has signature
      // (keyframes: Keyframe[]|PropertyIndexedKeyframes, options?: number|KeyframeAnimationOptions) => Animation
      return element.animate(...args);
    } catch (err) {
      onError(err);
      return;
    }
  };
};

const resolveEasing = (
  easing: string | undefined,
  element: HTMLElement,
  computedStyle: CSSStyleDeclaration
): string | undefined => {
  if (easing === undefined) {
    return undefined;
  }

  const resolved = evaluateCssExpression(easing, (varName) =>
    getCustomPropertyValue(element, computedStyle, varName)
  );
  if (resolved === undefined) {
    return "linear";
  }

  const trimmed = resolved.trim();

  // Validate against native WAAPI easing grammar (single <easing-function>,
  // rejecting comma lists, CSS-wide keywords, and unsupported Safari linear()).
  try {
    new KeyframeEffect(null, null, { easing: trimmed });
    return trimmed;
  } catch {
    return "linear";
  }
};

type ProgressListener = (index: number, progress: number | undefined) => void;

const createTarget = (element: Element) => {
  const $values = atom<AnimationValues | undefined>();
  const target = {
    $values,
    players: new Set<ProgressListener>(),
    sample: undefined as ((force?: boolean) => void) | undefined,
  };
  let unobserve: (() => void) | undefined;
  onStart($values, () => {
    // A display: contents wrapper has no box for IntersectionObserver.
    let visibleTarget = element;
    while (
      visibleTarget.parentElement &&
      getComputedStyle(visibleTarget).display === "contents"
    ) {
      visibleTarget = visibleTarget.parentElement;
    }
    unobserve = observeProgress(
      visibleTarget,
      () => target.sample?.(),
      (visible) => {
        if (visible) {
          target.sample?.(true);
        } else {
          $values.set(undefined);
        }
      }
    );
  });
  onStop($values, () => {
    unobserve?.();
    $values.set(undefined);
  });
  return target;
};

type AnimationProps = {
  id: string;
  action: AnimationAction;
  breakpoints: readonly RuntimeBreakpoint[];
  globalKeyframes?: GlobalKeyframesMap;
};

const Animate = ({
  id,
  action,
  breakpoints,
  globalKeyframes,
  isCanvas,
  onError,
  getTarget,
}: AnimationProps & {
  getTarget: (target: Element) => ReturnType<typeof createTarget>;
  isCanvas: boolean;
  onError: (err: unknown) => void;
}) => {
  const orderedBreakpoints = useMemo(
    () => orderRuntimeBreakpoints(breakpoints),
    [breakpoints]
  );

  const reducedMotionBreakpointIds = useMemo(
    () =>
      new Set(
        orderedBreakpoints
          .filter(isReducedMotionBreakpoint)
          .map((breakpoint) => breakpoint.id)
      ),
    [orderedBreakpoints]
  );

  const { matchingBreakpoints, prefersReducedMotion } =
    useMatchingBreakpoints(orderedBreakpoints);

  const { resolveKeyframes } = useMemo(
    () =>
      createAnimationBreakpointMatcher({
        matchingBreakpointIds: matchingBreakpoints,
        reducedMotionBreakpointIds,
        prefersReducedMotion,
      }),
    [matchingBreakpoints, prefersReducedMotion, reducedMotionBreakpointIds]
  );

  useLayoutEffect(() => {
    const selector = createChildrenSelector(id);
    const elements = document.querySelectorAll(selector);

    if (elements.length === 0) {
      return;
    }

    const total = elements.length * action.animations.length;

    const abortController = new AbortController();
    const disposables: (() => void)[] = [];

    disposables.push(() => {
      abortController.abort();
    });

    let index = 0;

    const resolvedKeyframes = action.animations.map((animation) =>
      resolveKeyframes(animation, globalKeyframes)
    );
    const proxySubjects = new Map<string, HTMLElement>();
    const animationTargets = new Map<Element, Animation[]>();

    for (const element of elements) {
      if (!(element instanceof HTMLElement)) {
        continue;
      }

      if (nonAnimatableTags.has(element.tagName)) {
        continue;
      }

      if (isProxySubjectOnly(element)) {
        const id = getProxySubjectId(element);
        proxySubjects.set(id, element);
        proxySubjects.set(getProxySampleId(id), element);
        continue;
      }

      const animations: Animation[] = [];
      // Players are inside the visible proxy subject. Its sibling carries
      // the actual timing animations, indexed by the authored entry.
      const proxySample = isProxySample(element);
      const subject = proxySample ? undefined : proxySubjects.get(element.id);
      const target = subject ?? element;
      if (!proxySample) {
        animationTargets.set(target, animations);
      }
      const proxyProgress = subject !== undefined;
      // Preserve styled sample order. With no styles, a progress-only wrapper
      // needs a stable first entry even if the polyfill drops a finished effect.
      const timingSampleIndex =
        proxySample &&
        element.hasAttribute("data-ws-progress-only") &&
        !resolvedKeyframes.some((frames) => frames?.length)
          ? resolvedKeyframes.findIndex((frames) => frames !== undefined)
          : -1;
      for (const [entryIndex, animation] of action.animations.entries()) {
        const activeKeyframes = resolvedKeyframes[entryIndex];
        if (
          activeKeyframes === undefined ||
          (activeKeyframes.length === 0 &&
            proxySample &&
            entryIndex !== timingSampleIndex)
        ) {
          continue;
        }

        const computedStyle = getComputedStyle(element);

        const timeline = getTimeline(
          action,
          element,
          computedStyle,
          index,
          total,
          proxySubjects
        );

        if (timeline === undefined) {
          return;
        }

        const easing =
          resolveEasing(animation.timing.easing, element, computedStyle) ??
          "linear";

        const direction = animation.timing.direction;
        const iterationStart =
          animation.timing.iterationStart !== undefined &&
          Number.isFinite(animation.timing.iterationStart) &&
          animation.timing.iterationStart >= 0
            ? animation.timing.iterationStart
            : undefined;
        const composite = animation.timing.composite;

        const keyframeEffectOptions: KeyframeEffectOptions = {
          easing,
          fill: animation.timing.fill,
          ...(direction !== undefined ? { direction } : {}),
          ...(iterationStart !== undefined ? { iterationStart } : {}),
          ...(composite !== undefined ? { composite } : {}),
        };

        const rangeStart = animation.timing.rangeStart
          ? getScrollRangeValue(
              animation.timing.rangeStart,
              element,
              computedStyle,
              index,
              total
            )
          : undefined;

        let rangeEnd = animation.timing.rangeEnd
          ? getScrollRangeValue(
              animation.timing.rangeEnd,
              element,
              computedStyle,
              index,
              total
            )
          : undefined;

        const keyframes = activeKeyframes.map((animationKeyframe) => {
          const keyframeEasing = resolveEasing(
            animationKeyframe.easing,
            element,
            computedStyle
          );
          const keyframe: Keyframe = {
            offset: animationKeyframe.offset,
            ...(keyframeEasing !== undefined ? { easing: keyframeEasing } : {}),
            ...(animationKeyframe.composite !== undefined
              ? { composite: animationKeyframe.composite }
              : {}),
          };

          for (const [property, value] of Object.entries(
            animationKeyframe.styles
          )) {
            if (property.startsWith("--")) {
              const initialValue =
                getComputedStyle(element).getPropertyValue(property) || "0";
              try {
                if ("registerProperty" in CSS) {
                  CSS.registerProperty({
                    // Seems like this syntax makes most properties animatable
                    // order matters
                    // for example moving <number> below the <length> makes opacity: var(--opacity) non animateable
                    syntax: [
                      "<number> | <number>+ | <number>#",
                      "<angle> | <angle>+ | <angle>#",
                      "<color> | <color>+ | <color>#",
                      "<length> | <length>+ | <length>#",
                      "<integer> | <integer>+ | <integer>#",
                      "<percentage> | <percentage>+ | <percentage>#",
                      "<length-percentage> | <length-percentage>+ | <length-percentage>#",
                      "<resolution> | <string> | <time> | <custom-ident> | <image>",
                      "<transform-function> | <transform-list> | <url>",
                    ].join(" | "),
                    inherits: true,
                    initialValue,
                    name: property,
                  });
                }
              } catch (error) {
                if (
                  error instanceof DOMException &&
                  error.name === "InvalidModificationError"
                ) {
                  // expected error
                } else {
                  console.error(
                    `Property registration error property="${property}" value="${initialValue}"`,
                    error
                  );
                }
              }

              keyframe[property] = toValue(value);
              continue;
            }
            if (property === "offset") {
              keyframe.cssOffset = toValue(value);
              continue;
            }
            if (property === "float") {
              keyframe.cssFloat = toValue(value);
              continue;
            }
            const waapiProperty = camelCase(property);
            if (
              waapiProperty === "offset" ||
              waapiProperty === "easing" ||
              waapiProperty === "composite"
            ) {
              continue;
            }
            keyframe[waapiProperty] = toValue(value);
          }
          return keyframe;
        });

        const duration = resolveTimeValue(
          animation.timing.duration,
          element,
          computedStyle,
          1
        );

        const delay = resolveTimeValue(
          animation.timing.delay,
          element,
          computedStyle,
          1
        );

        const endDelay = resolveTimeValue(
          animation.timing.endDelay,
          element,
          computedStyle,
          0
        );

        const iterations = resolveAnimationIterations(
          animation.timing.iterations,
          duration !== undefined
        );

        const keyframeEffectTimelineOptions: KeyframeEffectOptions = {
          ...keyframeEffectOptions,
          delay,
          // A numeric duration lets equal range bounds fire a finish event.
          duration: 1,
        };
        // A fixed-duration animation uses the timeline only as its trigger.
        if (duration === undefined) {
          keyframeEffectTimelineOptions.iterations = iterations;
          // The polyfill samples a document timeline. Scale sub-millisecond
          // intervals and delays together to preserve their scroll proportions.
          if (
            isPolyfillRequired &&
            iterations !== undefined &&
            iterations > 0 &&
            iterations < 1
          ) {
            const scale = 100_000;
            keyframeEffectTimelineOptions.duration = scale;
            keyframeEffectTimelineOptions.delay = (delay ?? 0) * scale;
          }
        }
        let keyframeTimeline = keyframes;

        const animationId = getAnimationId(
          id,
          `${animation.name ?? "-"}`,
          // Match each progress tracker to its sample even for duplicate names.
          proxyProgress || proxySample ? entryIndex : index
        );

        if (duration !== undefined) {
          // We are able to intercept only finish event, making rangeEnd = rangeStart
          // we will intercept it on rangeStart.
          rangeEnd = rangeStart;

          if (isCanvas) {
            // For duration animations, the timeline animation raises the finish event first.
            // Then, the duration-based animation executes.
            // If the fillMode is set to "both" or "forwards,"
            // the animations will combine incorrectly.
            // To reproduce: create an Out Duration Animation and observe that it doesn't work correctly on canvas.
            // Affects Canvas because we are not removing TimelineAnimation on canvas
            if (keyframeEffectTimelineOptions.fill === "both") {
              keyframeEffectTimelineOptions.fill = "backwards";
            }

            if (keyframeEffectTimelineOptions.fill === "forwards") {
              keyframeEffectTimelineOptions.fill = "none";
            }
          } else {
            // In the real world (not on canvas),
            // the issue described above doesn't occur since we remove the original animation.
            // However, another issue arises:
            // There's sometimes a slight delay between the animation actually finishing
            // and the corresponding finish event triggering.
            //
            // This can cause minor visual glitches upon reload because:
            // - TimelineAnimation has already finished and reached its final state.
            // - DurationAnimation has not yet started.
            //
            // To fix this, we prevent TimelineAnimation from resetting styles on finish
            // and hold the exact starting state (accounting for direction and iterationStart).
            if (keyframeEffectTimelineOptions.fill === "backwards") {
              keyframeEffectTimelineOptions.fill = "both";
            }
            if (keyframeEffectTimelineOptions.fill === "none") {
              keyframeEffectTimelineOptions.fill = "forwards";
            }

            const initialProgress = getInitialAnimationProgress(
              direction,
              iterationStart
            );
            if (initialProgress === 0 || initialProgress === 1) {
              const offsets = calcKeyframeOffsets(keyframes);
              const startKeyframes = keyframes.filter(
                (_, frameIndex) => offsets[frameIndex] === initialProgress
              );

              keyframeTimeline = [
                ...startKeyframes.map((keyframe) => ({
                  ...keyframe,
                  offset: 0,
                })),
                ...startKeyframes.map((keyframe) => ({
                  ...keyframe,
                  offset: 1,
                })),
              ];
              keyframeEffectTimelineOptions.direction = "normal";
              keyframeEffectTimelineOptions.iterationStart = 0;
            } else {
              // Fractional iterationStart: keep full keyframes + direction/iterationStart
              // and advance an imperceptible fraction so before-phase and finish-phase both
              // hold the interpolated starting state without flashing.
              keyframeEffectTimelineOptions.iterations = 0.0001;
            }
          }
        }

        const createDurationAnimation =
          duration !== undefined
            ? (timelineAnimation: Animation) => {
                // Create a ref to non undefined value for ts types
                timelineAnimation.addEventListener(
                  "finish",
                  () => {
                    if (!isCanvas) {
                      timelineAnimation.cancel();
                    }

                    const durationAnimation = safeAnimate(element, onError)(
                      keyframes,
                      {
                        ...keyframeEffectOptions,
                        duration,
                        delay,
                        ...(endDelay !== undefined ? { endDelay } : {}),
                        iterations,
                        id: animationId,
                      }
                    );

                    if (durationAnimation) {
                      animations[entryIndex] = durationAnimation;
                    }
                    disposables.push(() => {
                      durationAnimation?.cancel();
                    });

                    if (!isCanvas) {
                      return;
                    }

                    // On canvas we remove duration animation on any backward scroll
                    // As I see no other way to undo fill = forwards and fill = both animations
                    const subject =
                      action.type === "scroll"
                        ? document.scrollingElement
                        : action.type === "view" && action.subject
                          ? getSubjectElement(action.subject, element)
                          : getSelfOrStickyAncestorParent(
                              proxySubjects.get(element.id) ?? element
                            );

                    if (subject == null) {
                      return;
                    }
                    const source = getSourceElement("nearest", subject);

                    if (source == null) {
                      return;
                    }

                    const scrollHandleElement =
                      source === document.scrollingElement ? document : source;

                    const axis = action.axis ?? "block";
                    const isVertical = axis === "block" || axis === "y";
                    let previosScrollValue = isVertical
                      ? source.scrollTop
                      : source.scrollLeft;

                    const handleScroll = () => {
                      const currentScrollValue = isVertical
                        ? source.scrollTop
                        : source.scrollLeft;

                      if (currentScrollValue < previosScrollValue) {
                        durationAnimation?.cancel();
                        animations[entryIndex] = timelineAnimation;
                        scrollHandleElement.removeEventListener(
                          "scroll",
                          handleScroll
                        );
                      }
                      previosScrollValue = currentScrollValue;
                    };

                    scrollHandleElement.addEventListener(
                      "scroll",
                      handleScroll,
                      {
                        signal: abortController.signal,
                        passive: true,
                      }
                    );
                  },
                  {
                    signal: abortController.signal,
                  }
                );
              }
            : () => {};

        const animate = safeAnimate(element, onError);
        if (proxySample) {
          // Sample helps underlying animations compute properties at any progress.
          const sample = animate(keyframes, {
            easing: "linear",
            fill: "both",
            duration: 1000,
            id: animationId,
          });
          sample?.pause();
          disposables.push(() => sample?.cancel());
          continue;
        }

        const options = {
          ...keyframeEffectTimelineOptions,
          timeline,
          rangeStart,
          rangeEnd,
        };
        const nativeAnimation = animate(proxyProgress ? [] : keyframeTimeline, {
          ...options,
          id: animationId,
        });
        // Preserve the original range and inset index for styled entries.
        if (!proxyProgress && activeKeyframes.length > 0) {
          index++;
        }
        if (!nativeAnimation) {
          continue;
        }
        animations[entryIndex] = nativeAnimation;
        disposables.push(() => nativeAnimation.cancel());
        if (duration !== undefined) {
          disposables.push(markAnimationAsDurationEvent(nativeAnimation));
          createDurationAnimation(nativeAnimation);
          continue;
        }

        const { smoothing } = animation.timing;
        if (
          prefersReducedMotion ||
          smoothing === undefined ||
          typeof CSS.percent !== "function" ||
          (smoothing.type === "var" &&
            typeof window.CSSNumericValue?.parse !== "function") ||
          (smoothing.type === "unit" && smoothing.value === 0)
        ) {
          continue;
        }
        const tracker = animate([], { ...options, fill: "both" });
        if (tracker) {
          disposables.push(
            smoothScrollAnimation(
              nativeAnimation,
              tracker,
              createSmoothingDuration(smoothing, computedStyle)
            )
          );
        }
      }
    }

    const names = action.animations.map(({ name }, index) =>
      name && getAnimationEntryIndex(action.animations, name) === index
        ? name.trim()
        : undefined
    );
    for (const [target, animations] of animationTargets) {
      const state = getTarget(target);
      const { players, $values } = state;
      let lastFrame: number | null = null;
      state.sample = (force = false) => {
        if (!players.size && !$values.lc) {
          return;
        }
        const frame = document.timeline?.currentTime;
        if (!force && typeof frame === "number" && frame === lastFrame) {
          return;
        }
        lastFrame = typeof frame === "number" ? frame : null;
        const previous = $values.value;
        let next: AnimationValues | undefined;
        for (const [index, name] of names.entries()) {
          const animation = animations[index] as
            | (Animation & { overallProgress?: number | null })
            | undefined;
          const timing = animation?.effect?.getComputedTiming();
          if (players.size) {
            const progress = getAnimationProgress(animation, timing);
            for (const listener of players) {
              listener(index, progress);
            }
          }
          if (!$values.lc || !name) {
            continue;
          }
          // The zero-length scroll trigger isn't the authored duration effect.
          const effect =
            animation && !isDurationEventAnimation(animation)
              ? animation
              : undefined;
          const value = {
            progress: effect ? (timing?.progress ?? undefined) : undefined,
            currentIteration: effect
              ? (timing?.currentIteration ?? undefined)
              : undefined,
            overallProgress: effect?.overallProgress ?? undefined,
            playState: effect?.playState,
          };
          if (!shallowEqual(previous?.[name], value)) {
            // Copy at most once per sample. Names may include "__proto__".
            next ??= Object.assign(
              Object.create(null) as AnimationValues,
              previous
            );
            next[name] = value;
          }
        }
        if (next) {
          $values.set(next);
        }
      };
      disposables.push(() => {
        state.sample = undefined;
        $values.set(undefined);
        for (const [index] of action.animations.entries()) {
          for (const listener of players) {
            listener(index, undefined);
          }
        }
      });
    }

    return () => {
      disposables.forEach((dispose) => dispose());
    };
  }, [
    action,
    globalKeyframes,
    id,
    isCanvas,
    onError,
    resolveKeyframes,
    getTarget,
    prefersReducedMotion,
  ]);

  return undefined;
};

const formatKeyframeRule = (
  name: string,
  styles: Record<string, Parameters<typeof toValue>[0] | undefined> | undefined
) => {
  const declarations =
    styles === undefined
      ? ""
      : Object.entries(styles)
          .map(([property, value]) => `${property}:${toValue(value)};`)
          .join("\n");
  return `
    @keyframes ${name} {
      from {
        ${declarations}
      }
    }`;
};

const sanitizeCssEasing = (easing: string | undefined): string | undefined => {
  if (easing === undefined) {
    return undefined;
  }
  const trimmed = easing.trim();
  if (trimmed.length === 0 || /[;{}]/.test(trimmed)) {
    return undefined;
  }
  return trimmed;
};

const formatPhaseKeyframeRule = (
  name: string,
  stopList: AnimationKeyframe[]
) => {
  const offsets = calcKeyframeOffsets(stopList);
  const stops = stopList
    .map((stop, stopIndex) => {
      const offset = offsets[stopIndex];
      if (offset === undefined || Number.isFinite(offset) === false) {
        return "";
      }
      const declarations = Object.entries(stop.styles)
        .map(([property, value]) => `${property}:${toValue(value)};`)
        .join("\n");
      const safeStopEasing =
        stopIndex < stopList.length - 1
          ? sanitizeCssEasing(stop.easing)
          : undefined;
      const easingDecl =
        safeStopEasing !== undefined
          ? `\nanimation-timing-function: ${safeStopEasing};`
          : "";
      return `
      ${formatKeyframeOffset(offset)} {
        ${declarations}${easingDecl}
      }`;
    })
    .filter(Boolean)
    .join("\n");
  return `
    @keyframes ${name} {
      ${stops}
    }`;
};

const isAdditiveComposite = (composite: string | undefined) =>
  composite === "add" || composite === "accumulate";

const usesAdditiveCompositeAtStart = (
  timingComposite: AnimationAction["animations"][number]["timing"]["composite"],
  stopList: AnimationKeyframe[],
  initialProgress: number
): boolean => {
  if (initialProgress === 0 || initialProgress === 1) {
    const offsets = calcKeyframeOffsets(stopList);
    let hasStartStop = false;
    for (let i = 0; i < offsets.length; i++) {
      if (offsets[i] !== initialProgress) {
        continue;
      }
      hasStartStop = true;
      const stopComposite = stopList[i]?.composite;
      const effective =
        stopComposite === undefined || stopComposite === "auto"
          ? timingComposite
          : stopComposite;
      if (isAdditiveComposite(effective)) {
        return true;
      }
    }
    return hasStartStop === false && isAdditiveComposite(timingComposite);
  }
  return (
    isAdditiveComposite(timingComposite) ||
    stopList.some((stop) => isAdditiveComposite(stop.composite))
  );
};

const formatInitialKeyframeRuleForStops = (
  name: string,
  stopList: AnimationKeyframe[],
  initialProgress: number,
  timingComposite: AnimationAction["animations"][number]["timing"]["composite"]
) => {
  if (
    stopList.length === 0 ||
    usesAdditiveCompositeAtStart(timingComposite, stopList, initialProgress)
  ) {
    return formatKeyframeRule(name, undefined);
  }
  if (initialProgress === 0 || initialProgress === 1) {
    return formatKeyframeRule(
      name,
      findKeyframeStylesAtOffset(stopList, initialProgress)
    );
  }
  return formatPhaseKeyframeRule(name, stopList);
};

const wrapInMediaQuery = (rule: string, mediaQuery: string | undefined) =>
  mediaQuery === undefined
    ? rule
    : `
    @media ${mediaQuery} {
      ${rule}
    }`;

export const buildStylesBeforeAnimateCss = ({
  id,
  action,
  breakpoints,
  globalKeyframes,
}: AnimationProps): string => {
  const selector = createChildrenSelector(id, true);
  const animationsWithInitialStyles = action.animations.filter(
    (animation) =>
      animation.timing.fill === "backwards" || animation.timing.fill === "both"
  );

  const hasPerAnimationRequirements = animationsWithInitialStyles.some(
    (animation) =>
      animation.keyframeName !== undefined ||
      (animation.enabled !== undefined && animation.enabled.length > 0) ||
      getInitialAnimationProgress(
        animation.timing.direction,
        animation.timing.iterationStart
      ) !== 0 ||
      isAdditiveComposite(animation.timing.composite) ||
      animation.keyframes.some((stop) => isAdditiveComposite(stop.composite))
  );

  if (hasPerAnimationRequirements === false) {
    const mergedStyles: Record<
      string,
      Parameters<typeof toValue>[0] | undefined
    > = {};
    for (const animation of animationsWithInitialStyles) {
      Object.assign(
        mergedStyles,
        findKeyframeStylesWithZeroOffset(animation.keyframes)
      );
    }
    return `
    ${formatKeyframeRule(`ws-scroll-animation-${id}`, mergedStyles)}

    @media (prefers-reduced-motion: no-preference) {
      ${selector} {
        animation-name: ws-scroll-animation-${id};
        animation-fill-mode: backwards;
        animation-play-state: paused;
        animation-duration: 1ms;
      }
    }
    `;
  }

  const orderedBreakpoints = orderRuntimeBreakpoints(breakpoints);
  const nonReducedBreakpoints = orderedBreakpoints.filter(
    (breakpoint) => isReducedMotionBreakpoint(breakpoint) === false
  );
  const reducedBreakpoints = orderedBreakpoints.filter(
    isReducedMotionBreakpoint
  );
  const baseBreakpoint = nonReducedBreakpoints.find(
    (breakpoint) => getBreakpointMediaQuery(breakpoint) === undefined
  );

  const perAnimationRules: Array<{
    keyframeId: string;
    nonReducedRules: string[];
    reducedRules: string[];
  }> = [];
  const animationEntries: Array<{
    name: string;
    duration: string;
    delay?: string;
    timingFunction?: string;
  }> = [];

  animationsWithInitialStyles.forEach((animation, animationIndex) => {
    const keyframeId = `ws-scroll-animation-${id}-${animationIndex}`;
    const initialProgress = getInitialAnimationProgress(
      animation.timing.direction,
      animation.timing.iterationStart
    );
    const isFractionalPhase = initialProgress > 0 && initialProgress < 1;
    const timingComposite = animation.timing.composite;
    const enabledByBreakpointId = new Map(animation.enabled ?? []);
    const addEntry = () => {
      animationEntries.push({
        name: keyframeId,
        duration: isFractionalPhase ? "1s" : "1ms",
        ...(isFractionalPhase
          ? {
              delay: `-${Number(initialProgress.toFixed(6))}s`,
              timingFunction:
                sanitizeCssEasing(animation.timing.easing) ?? "linear",
            }
          : {}),
      });
    };

    const formatStopsRule = (stopList: AnimationKeyframe[]) =>
      formatInitialKeyframeRuleForStops(
        keyframeId,
        stopList,
        initialProgress,
        timingComposite
      );

    let variantsByBreakpointId: Map<string, AnimationKeyframe[]>;
    let inlineWithoutBaseRule: string | undefined;
    if (animation.keyframeName === undefined) {
      if (
        animation.keyframes.length === 0 ||
        usesAdditiveCompositeAtStart(
          timingComposite,
          animation.keyframes,
          initialProgress
        ) ||
        (isFractionalPhase === false &&
          findKeyframeStylesAtOffset(animation.keyframes, initialProgress) ===
            undefined)
      ) {
        return;
      }
      if (breakpoints.length === 0) {
        perAnimationRules.push({
          keyframeId,
          nonReducedRules: [formatStopsRule(animation.keyframes)],
          reducedRules: [],
        });
        addEntry();
        return;
      }
      if (baseBreakpoint !== undefined) {
        variantsByBreakpointId = new Map([
          [baseBreakpoint.id, animation.keyframes],
        ]);
      } else {
        variantsByBreakpointId = new Map();
        inlineWithoutBaseRule = formatStopsRule(animation.keyframes);
      }
    } else {
      if (
        isAdditiveComposite(timingComposite) ||
        globalKeyframes === undefined ||
        !Object.hasOwn(globalKeyframes, animation.keyframeName)
      ) {
        return;
      }
      variantsByBreakpointId = new Map(globalKeyframes[animation.keyframeName]);
    }

    const nonReducedRules: string[] =
      inlineWithoutBaseRule !== undefined ? [inlineWithoutBaseRule] : [];
    const reducedRules: string[] = [];
    const emptyRule = formatKeyframeRule(keyframeId, undefined);
    const isBaseDisabled =
      baseBreakpoint !== undefined &&
      enabledByBreakpointId.get(baseBreakpoint.id) === false;

    const emitGatedRule = ({
      target,
      rule,
      outerMediaQuery,
      initialEnabled,
      priorOverrides,
    }: {
      target: string[];
      rule: string;
      outerMediaQuery: string | undefined;
      initialEnabled: boolean;
      priorOverrides: readonly {
        mediaQuery: string | undefined;
        enabled: boolean;
      }[];
    }): boolean => {
      const wrap = (inner: string) => wrapInMediaQuery(inner, outerMediaQuery);
      if (
        initialEnabled &&
        priorOverrides.some((override) => override.enabled === false) === false
      ) {
        target.push(wrap(rule));
        return true;
      }
      if (
        initialEnabled === false &&
        priorOverrides.some((override) => override.enabled) === false
      ) {
        return false;
      }
      let emitted = false;
      if (initialEnabled) {
        target.push(wrap(rule));
        emitted = true;
      }
      for (const override of priorOverrides) {
        if (override.enabled || emitted) {
          target.push(
            wrap(
              wrapInMediaQuery(
                override.enabled ? rule : emptyRule,
                override.mediaQuery
              )
            )
          );
          emitted = true;
        }
      }
      return emitted;
    };

    const replayVariants = (
      target: string[],
      variants: readonly { mediaQuery: string | undefined; rule: string }[],
      outerMediaQuery: string | undefined
    ): boolean => {
      for (const variant of variants) {
        target.push(
          wrapInMediaQuery(
            wrapInMediaQuery(variant.rule, variant.mediaQuery),
            outerMediaQuery
          )
        );
      }
      return variants.length > 0;
    };

    const priorNonReducedOverrides: Array<{
      mediaQuery: string | undefined;
      enabled: boolean;
    }> = [];
    const priorNonReducedVariants: Array<{
      mediaQuery: string | undefined;
      rule: string;
    }> =
      inlineWithoutBaseRule !== undefined
        ? [{ mediaQuery: undefined, rule: inlineWithoutBaseRule }]
        : [];

    for (const bp of nonReducedBreakpoints) {
      const mediaQuery = getBreakpointMediaQuery(bp);
      const bpEnabled = enabledByBreakpointId.get(bp.id);
      const variant = variantsByBreakpointId.get(bp.id);
      const variantRule =
        variant !== undefined ? formatStopsRule(variant) : undefined;

      if (bpEnabled === false) {
        if (nonReducedRules.length > 0) {
          nonReducedRules.push(wrapInMediaQuery(emptyRule, mediaQuery));
        }
        if (mediaQuery !== undefined) {
          priorNonReducedOverrides.push({ mediaQuery, enabled: false });
        }
        if (variantRule !== undefined) {
          priorNonReducedVariants.push({ mediaQuery, rule: variantRule });
        }
        continue;
      }

      if (bpEnabled === true) {
        if (variantRule !== undefined) {
          nonReducedRules.push(wrapInMediaQuery(variantRule, mediaQuery));
          priorNonReducedVariants.push({ mediaQuery, rule: variantRule });
        } else {
          replayVariants(nonReducedRules, priorNonReducedVariants, mediaQuery);
        }
        if (mediaQuery !== undefined) {
          priorNonReducedOverrides.push({ mediaQuery, enabled: true });
        }
        continue;
      }

      if (variantRule !== undefined) {
        emitGatedRule({
          target: nonReducedRules,
          rule: variantRule,
          outerMediaQuery: mediaQuery,
          initialEnabled: isBaseDisabled === false,
          priorOverrides: priorNonReducedOverrides,
        });
        priorNonReducedVariants.push({ mediaQuery, rule: variantRule });
      }
    }

    let emittedReducedRule = false;
    let hasUnconditionalReducedEnable = false;
    let isUnconditionalReducedDisabled = false;
    let hasUnconditionalReducedVariant = false;
    const priorReducedVariants: Array<{
      mediaQuery: string | undefined;
      rule: string;
    }> = [];
    const priorConditionalReducedOverrides: Array<{
      mediaQuery: string | undefined;
      enabled: boolean;
    }> = [];

    for (const bp of reducedBreakpoints) {
      const mediaQuery = getBreakpointMediaQuery(bp);
      const bpEnabled = enabledByBreakpointId.get(bp.id);
      const isUnconditional = bp.reducedMotion === "unconditional";
      const explicitVariant = variantsByBreakpointId.get(bp.id);
      const explicitRule =
        explicitVariant !== undefined
          ? formatStopsRule(explicitVariant)
          : undefined;
      if (explicitRule !== undefined) {
        if (isUnconditional) {
          hasUnconditionalReducedVariant = true;
        }
        priorReducedVariants.push({
          mediaQuery: isUnconditional ? undefined : mediaQuery,
          rule: explicitRule,
        });
      }

      if (bpEnabled === false) {
        if (isUnconditional) {
          hasUnconditionalReducedEnable = false;
          isUnconditionalReducedDisabled = true;
        } else if (mediaQuery !== undefined) {
          priorConditionalReducedOverrides.push({ mediaQuery, enabled: false });
        }
        if (emittedReducedRule) {
          reducedRules.push(wrapInMediaQuery(emptyRule, mediaQuery));
        }
        continue;
      }

      if (isUnconditional && bpEnabled === true) {
        hasUnconditionalReducedEnable = true;
        isUnconditionalReducedDisabled = false;
      }

      const isExplicitlyEnabled =
        bpEnabled === true ||
        (bpEnabled === undefined && hasUnconditionalReducedEnable);

      if (explicitRule !== undefined) {
        const emitted = emitGatedRule({
          target: reducedRules,
          rule: explicitRule,
          outerMediaQuery: mediaQuery,
          initialEnabled: isExplicitlyEnabled
            ? true
            : isUnconditionalReducedDisabled
              ? false
              : isBaseDisabled === false,
          priorOverrides:
            bpEnabled === true
              ? []
              : hasUnconditionalReducedEnable || isUnconditionalReducedDisabled
                ? priorConditionalReducedOverrides
                : [
                    ...priorNonReducedOverrides,
                    ...priorConditionalReducedOverrides,
                  ],
        });
        if (emitted) {
          emittedReducedRule = true;
        }
      } else if (
        bpEnabled === true &&
        replayVariants(
          reducedRules,
          hasUnconditionalReducedVariant
            ? priorReducedVariants
            : [...priorNonReducedVariants, ...priorReducedVariants],
          mediaQuery
        )
      ) {
        emittedReducedRule = true;
      }

      if (
        isUnconditional === false &&
        bpEnabled === true &&
        mediaQuery !== undefined
      ) {
        priorConditionalReducedOverrides.push({ mediaQuery, enabled: true });
      }
    }

    if (nonReducedRules.length > 0 || reducedRules.length > 0) {
      perAnimationRules.push({ keyframeId, nonReducedRules, reducedRules });
      addEntry();
    }
  });

  if (animationEntries.length === 0) {
    return "";
  }

  const hasAnyReducedMotionRule = perAnimationRules.some(
    (entry) => entry.reducedRules.length > 0
  );
  const keyframeRules: string[] = [];
  for (const entry of perAnimationRules) {
    keyframeRules.push(...entry.nonReducedRules);
    if (hasAnyReducedMotionRule && entry.nonReducedRules.length > 0) {
      keyframeRules.push(
        wrapInMediaQuery(
          formatKeyframeRule(entry.keyframeId, undefined),
          "(prefers-reduced-motion: reduce)"
        )
      );
    }
    keyframeRules.push(...entry.reducedRules);
  }

  const hasFractionalPhase = animationEntries.some(
    (entry) => entry.delay !== undefined
  );
  const animationNames = animationEntries.map((entry) => entry.name).join(", ");
  const animationDurations = hasFractionalPhase
    ? animationEntries.map((entry) => entry.duration).join(", ")
    : "1ms";
  const animationDelays = hasFractionalPhase
    ? `\n        animation-delay: ${animationEntries.map((entry) => entry.delay ?? "0s").join(", ")};`
    : "";
  const animationTimingFunctions = hasFractionalPhase
    ? `\n        animation-timing-function: ${animationEntries.map((entry) => entry.timingFunction ?? "linear").join(", ")};`
    : "";
  const animationFillMode = hasFractionalPhase ? "both" : "backwards";

  const animationRule = `
      ${selector} {
        animation-name: ${animationNames};
        animation-fill-mode: ${animationFillMode};
        animation-play-state: paused;
        animation-duration: ${animationDurations};${animationDelays}${animationTimingFunctions}
      }`;

  // We use animation to set initial styles to ensure the exact same behavior
  // (including specificity and keyframe composition) as the animation executed afterward.
  // Emitting one @keyframes name per animation entry lets CSS natively cascade
  // overlapping width and media-condition @media rules independently.
  return `
    ${keyframeRules.join("\n")}

    ${
      hasAnyReducedMotionRule
        ? animationRule
        : `@media (prefers-reduced-motion: no-preference) {${animationRule}
    }`
    }
    `;
};

/**
 * We use JavaScript to execute animations.
 * For animations that run initially, such as scroll or view-based animations,
 * we need to set the initial position during server rendering.
 *
 * On the client side, there's another issue: we use Scroll and View Timeline polyfills.
 * These polyfills must be loaded dynamically because they rely on the `window` object globally,
 * making them incompatible with standard imports.
 * Similarly, for SSR, we need to set styles if the polyfill hasn't loaded yet.
 */
const StylesBeforeAnimate = (props: AnimationProps) => {
  const selector = createChildrenSelector(props.id, true);
  const noscriptStyleContent = `${selector} { animation: none; }`;
  const styleContent = buildStylesBeforeAnimateCss(props);

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: styleContent }} />
      <noscript>
        <style
          dangerouslySetInnerHTML={{ __html: noscriptStyleContent }}
        ></style>
      </noscript>
    </>
  );
};

type AnimateChildrenProps = {
  debug?: boolean;
  children?: React.ReactNode;
  action?: AnimationAction;
  [idAttribute]?: string;
  [animationCanPlayOnCanvasProperty]?: boolean;
};

const handleGetDebugContent = (element: HTMLElement) => {
  const animationsProgress = element.getAnimations().map((anim) => ({
    id: anim.id,
    name: getNameFromAninmationId(anim.id),
    progress: anim.effect?.getComputedTiming().progress,
  }));

  const textLines = [
    ...new Map(
      animationsProgress.map(({ id, name, progress }) =>
        progress == null
          ? [id, `${name}: idle`]
          : [id, `${name}: ${(progress * 100).toFixed(1)}%`]
      )
    ).values(),
  ];

  // If no animations, return empty string
  if (textLines.length === 0) {
    return "";
  }

  // Find longest line
  const longestLength = Math.max(...textLines.map((line) => line.length));

  // Pad each line to match the longest length
  const paddedLines = textLines.map((line) => {
    const lastSpaceIndex = line.lastIndexOf(" ");
    if (lastSpaceIndex === -1) {
      return line.padEnd(longestLength);
    }

    const firstPart = line.substring(0, lastSpaceIndex);
    const lastPart = line.substring(lastSpaceIndex + 1);
    const spacesToAdd = longestLength - line.length;

    return `${firstPart}${" ".repeat(spacesToAdd + 1)}${lastPart}`;
  });

  return paddedLines.join("\n");
};

// @todo: With high probablity it will be unified animation object
export const AnimateChildren = forwardRef<
  ElementRef<"div">,
  AnimateChildrenProps
>(
  (
    {
      debug = false,
      children,
      action,
      [animationCanPlayOnCanvasProperty]: canPlayOnCanvas,
      [idAttribute]: instanceId,
      ...props
    },
    ref
  ) => {
    const nakedId = useId();
    const id = escapeCssSpecifier(nakedId);
    const parent = useContext(AnimationGroupContext);
    const [getTarget] = useState(() => {
      const targets = new WeakMap<Element, ReturnType<typeof createTarget>>();
      return (element: Element) => {
        let target = targets.get(element);
        if (!target) {
          target = createTarget(element);
          targets.set(element, target);
        }
        return target;
      };
    });
    const group = useMemo(
      () => ({
        parent,
        instanceId,
        empty: !action?.animations.length,
        subscribeValues(
          element: Element,
          listener: (values?: AnimationValues) => void
        ) {
          const target = element.closest(createChildrenSelector(id));
          return target
            ? getTarget(target).$values.subscribe(listener)
            : () => {};
        },
        connect(element: Element, entryName?: string) {
          const entryIndex = getAnimationEntryIndex(
            action?.animations ?? [],
            entryName
          );
          // A nested player follows the existing animation on its containing child.
          const target = element.closest(createChildrenSelector(id));
          const state = target ? getTarget(target) : undefined;
          return {
            $progress: {
              subscribe(listener: (progress: number | undefined) => void) {
                let previous: number | undefined;
                let nearViewport = false;
                const requestState = (force = false) => {
                  state?.sample?.(force);
                };
                const onProgress: ProgressListener = (index, progress) => {
                  if (
                    index !== entryIndex ||
                    !nearViewport ||
                    progress === previous
                  ) {
                    return;
                  }
                  previous = progress;
                  listener(progress);
                };
                state?.players.add(onProgress);
                listener(undefined);
                const unobserve = observeProgress(
                  element,
                  () => requestState(),
                  (visible) => {
                    nearViewport = visible;
                    if (visible) {
                      requestState(true);
                    } else if (previous !== undefined) {
                      previous = undefined;
                      listener(undefined);
                    }
                  }
                );
                return () => {
                  unobserve();
                  state?.players.delete(onProgress);
                };
              },
            },
            $visible: {
              subscribe: (listener: (visible: boolean) => void) =>
                observe(listener, element, "0px"),
            },
          };
        },
      }),
      [id, parent, getTarget, instanceId, action]
    );
    const [updateKey, setUpdateKey] = useState(0);
    const [hardResetKey, setHardResetKey] = useState(0);
    const previousPinnedRef = useRef(action?.isPinned);
    const {
      renderer,
      breakpoints,
      keyframes: globalKeyframes,
      onError,
    } = useContext(ReactSdkContext);
    const breakpointsRef = useRef(breakpoints);

    useEffect(() => {
      // ViewTimeline-Based Scroll-Driven Animations (WAAPI) Not Working When Page Opens in Background Tab (e.g. Cmd+Click)
      // https://issuetracker.google.com/issues/409512698
      const abortController = new AbortController();
      document.addEventListener(
        "visibilitychange",
        () => {
          if (document.visibilityState === "visible") {
            setUpdateKey((prev) => prev + 1);
          }
        },
        {
          signal: abortController.signal,
          once: true,
        }
      );

      return () => {
        abortController.abort();
      };
    }, []);

    useEffect(() => {
      // Intercept custom properties changes on canvas
      // and force rerender on any change
      if (renderer !== "canvas") {
        return;
      }

      const styleElement = document.querySelector(
        'style[data-webstudio="user-styles"]'
      );

      if (styleElement === null) {
        console.error(
          'Style element with attribute `data-webstudio="user-styles"` not found'
        );
        return;
      }

      if (styleElement instanceof HTMLStyleElement === false) {
        return;
      }

      let customPropertiesSet = extractCssProperties(styleElement);

      const observer = new MutationObserver(() => {
        const newPropsSet = extractCssProperties(styleElement);
        // Used only on canvas
        const diffSet = newPropsSet.symmetricDifference(customPropertiesSet);

        if (diffSet.size === 0) {
          return;
        }

        setUpdateKey((prev) => prev + 1);

        customPropertiesSet = newPropsSet;
      });

      observer.observe(styleElement, {
        childList: true,
        subtree: true,
        characterData: true,
      });

      return () => {
        observer.disconnect();
      };
    }, [id, renderer]);

    useEffect(() => {
      // In the builder, when switching render modes and/or breakpoints,
      // animations sometimes fail to recalculate various screen dimensions.
      // It seems to be a Chrome issue.
      // I’m not sure if it also occurs on regular websites during resizing
      // and/or scaling changes. For now, the fix is applied only to the builder.
      if (renderer === undefined) {
        return;
      }

      const abortController = new AbortController();

      window.addEventListener(
        "resize",
        () => {
          setUpdateKey((prev) => prev + 1);
        },
        { signal: abortController.signal }
      );

      return () => {
        abortController.abort();
      };
    }, [id, renderer]);

    useEffect(() => {
      if (action?.isPinned === previousPinnedRef.current) {
        return;
      }
      previousPinnedRef.current = action?.isPinned;

      // Force refresh by toggling the pin button. This is like last resort to avoid reload.
      if (action?.isPinned) {
        setHardResetKey((prev) => prev + 1);
        setUpdateKey((prev) => prev + 1);
      }
    }, [action?.isPinned]);

    useEffect(() => {
      // Update on breakpoints change, builder only
      if (renderer === undefined) {
        return;
      }

      if (breakpointsRef.current !== breakpoints) {
        return;
      }
      breakpointsRef.current = breakpoints;

      setUpdateKey((prev) => prev + 1);
    }, [breakpoints, renderer]);

    useEffect(() => {
      const selector = createSelector(id);
      const element = document.querySelector(selector);
      if (element === null) {
        console.error(`Element with selector ${selector} not found`);
        return;
      }

      const observer = new MutationObserver((mutations) => {
        const nodes = new Set<Node>();

        // Temporary elements are created to measure sizes during selections and other canvas interactions.
        // These should not be tracked.
        mutations.forEach((mutation) => {
          if (mutation.type === "childList") {
            mutation.addedNodes.forEach((node) => {
              if (node instanceof HTMLElement && node.tagName === "STYLE") {
                return;
              }
              if (node instanceof HTMLElement && node.tagName === "NOSCRIPT") {
                return;
              }

              nodes.add(node);
            });
            mutation.removedNodes.forEach((node) => {
              nodes.delete(node);
            });
          }
        });

        if (nodes.size > 0) {
          setUpdateKey((prev) => prev + 1);
        }
      });

      observer.observe(element, { childList: true, subtree: false });
      // Parent-level mutations are useful in the builder where drag/drop and
      // selection overlays can affect animation measurement. On published sites
      // they also catch unrelated siblings, for example Radix portals appended
      // to body on first interaction, which restarts entry animations.
      if (renderer !== undefined && element.parentElement !== null) {
        observer.observe(element.parentElement, {
          childList: true,
          subtree: false,
        });
      }

      return () => {
        observer.disconnect();
      };
    }, [id, hardResetKey, renderer]);

    const isCanvas = renderer === "canvas";
    const canAnimate = isCanvas
      ? (action?.isPinned ?? false) || (canPlayOnCanvas ?? false)
      : true;

    const canDebug = renderer === undefined ? false : (action?.debug ?? false);

    const isBannerVisible =
      renderer === "canvas" && Children.count(children) === 0;

    const childrenToShow = isBannerVisible
      ? "Add the instances you want to animate."
      : children;

    const animation = action &&
      canAnimate && {
        id,
        action,
        breakpoints,
        globalKeyframes,
      };
    const fallback = animation && <StylesBeforeAnimate {...animation} />;

    return (
      <>
        {animation && (
          <ClientOnly fallback={fallback}>
            <Suspense fallback={fallback}>
              <ErrorBoundary
                fallback={null}
                onError={(error) => {
                  console.error(`Polyfill loading error`, error);
                }}
              >
                <PolyfillLoader />
                {debug && <DebugDelayLoader />}
                {renderer === "canvas" && <StyleUpdateFix />}
              </ErrorBoundary>
              <Animate
                key={`${updateKey}`}
                {...animation}
                getTarget={getTarget}
                isCanvas={isCanvas}
                onError={onError}
              />
              {canDebug && (
                <DebugAnimation
                  key={`${updateKey}-debug`}
                  selector={createChildrenSelector(id)}
                  getContent={handleGetDebugContent}
                />
              )}
            </Suspense>
          </ClientOnly>
        )}
        <div
          ref={ref}
          {...{ [componentAttributeId]: id, [idAttribute]: instanceId }}
          {...props}
          style={isBannerVisible ? undefined : { display: "contents" }}
          key={hardResetKey}
        >
          <AnimationGroupContext.Provider value={group}>
            {childrenToShow}
          </AnimationGroupContext.Provider>
        </div>
      </>
    );
  }
);
