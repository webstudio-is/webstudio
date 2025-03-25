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
import { ClientOnly } from "./shared/client-only";
import { PolyfillLoader } from "./shared/scroll-polyfill";
import { DebugDelayLoader } from "./shared/debug-delay-loader";
import {
  escapeCssSpecifier,
  convertToSupportedRangeUnit,
  evaluateCssExpression,
  splitOutsideBrackets,
} from "./shared/css-utils";
import { findKeyframeStylesWithZeroOffset } from "./shared/keyframes";
import { toValue } from "@webstudio-is/css-engine/runtime";
import { getSourceElement, getSubjectElement } from "./shared/scroll";
import type {
  AnimationAction,
  InsetUnitValue,
  RangeUnitValue,
  ScrollNamedRange,
  ViewNamedRange,
} from "@webstudio-is/sdk";

import { ReactSdkContext } from "@webstudio-is/react-sdk/runtime";
import { DebugAnimation } from "./debug-animation";

import {
  getProxySubjectId,
  isProxySample,
  isProxySubjectOnly,
  noInitialAnimationAttribute,
} from "./shared/proxy-helpers";
import {
  matchMediaBreakpoints,
  useMatchingBreakpoints,
} from "./shared/breakpoints";
import { useMemo } from "react";
import { animationCanPlayOnCanvasAttribute } from "@webstudio-is/react-sdk";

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

const cartesian = <A, B>(a: A[], b: B[]) =>
  a.flatMap((x) => b.map((y) => [x, y] as const));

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
  index: number,
  total: number
) => {
  const computedStyle = getComputedStyle(element);
  const elementFontSize = parseFloat(computedStyle.fontSize);

  const newValue = { ...value };
  if (newValue.type === "unparsed") {
    newValue.value = evaluateCssExpression(newValue.value, (varName) => {
      // sibling-index() and sibling-count()
      if (varName === "--index") {
        return `${index}`;
      }

      if (varName === "--total") {
        return `${total}`;
      }

      if (varName === "sibling-index()") {
        return `${index}`;
      }

      if (varName === "sibling-count()") {
        return `${total}`;
      }

      return computedStyle.getPropertyValue(varName);
    });
  }

  const convertedValue = toValue(
    convertToSupportedRangeUnit(newValue, { elementFontSize })
  );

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
  index: number,
  total: number
) => {
  const computedStyle = getComputedStyle(element);
  const elementFontSize = parseFloat(computedStyle.fontSize);

  let newValue = { ...insetValue };

  if (newValue.type === "keyword") {
    // Try parse inset from computed style
    let timelineInsetValue = computedStyle.getPropertyValue(
      "view-timeline-inset"
    );

    if (timelineInsetValue === "") {
      timelineInsetValue = computedStyle.getPropertyValue(
        "--view-timeline-inset"
      );
    }

    if (timelineInsetValue === "") {
      return insetValue.value;
    }

    const values = splitOutsideBrackets(timelineInsetValue);

    newValue = {
      type: "unparsed",
      value: insetType === "start" ? values[0] : (values[1] ?? values[0]),
    };
  }

  // const style = getComputedStyle(element);
  if (newValue.type === "unparsed") {
    newValue.value = evaluateCssExpression(newValue.value, (varName) => {
      if (varName === "--index") {
        return `${index}`;
      }
      if (varName === "--total") {
        return `${total}`;
      }
      return computedStyle.getPropertyValue(varName);
    });
  }

  const convertedValue = toValue(
    convertToSupportedRangeUnit(newValue, { elementFontSize })
  );

  return convertedValue;
};

const getTimeline = (
  action: AnimationAction,
  element: HTMLElement,
  index: number,
  total: number,
  proxySubjects: Map<string, HTMLElement>
) => {
  const type = action.type;
  switch (type) {
    case "scroll": {
      const source = getSourceElement(action.source ?? "root", element);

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
        : (proxySubjects.get(element.id) ?? element);

      if (subject === undefined) {
        console.error("Subject is not found ", action.subject);
        return;
      }

      const insetStart = getInsetValue(
        action.insetStart ?? { type: "keyword", value: "auto" },
        "start",
        element,
        index,
        total
      );
      const insetEnd = getInsetValue(
        action.insetEnd ?? { type: "keyword", value: "auto" },
        "end",
        element,
        index,
        total
      );

      return new ViewTimeline({
        subject,
        axis: action.axis ?? "block",
        inset: `${insetStart} ${insetEnd}`,
      });
    }

    default:
      (type) satisfies never;
  }
};

const getAnimationId = (id: string, animationName: string, index: number) => {
  return `${animationName}-=#=-${id}-=#=-${index}`;
};

const getNameFromAninmationId = (id: string) => {
  return id.split("-=#=-")[0];
};

const nonAnimatableTags = new Set(["STYLE", "SCRIPT", "LINK", "META", "TITLE"]);

const Animate = ({
  id,
  action,
  breakpoints,
}: {
  id: string;
  action: AnimationAction;
  breakpoints: { id: string; minWidth?: number; maxWidth?: number }[];
}) => {
  const matchingBreakpoints = useMatchingBreakpoints(breakpoints);

  const isEnabled = useMemo(
    () => matchMediaBreakpoints(matchingBreakpoints),
    [matchingBreakpoints]
  );

  useLayoutEffect(() => {
    if (!window.matchMedia("(prefers-reduced-motion: no-preference)").matches) {
      return;
    }

    const selector = createChildrenSelector(id);
    const elements = document.querySelectorAll(selector);

    if (elements.length === 0) {
      return;
    }

    const elementsAnimations =
      action.type === "scroll" // check type to avoid ts errors
        ? cartesian(Array.from(elements), action.animations)
        : cartesian(Array.from(elements), action.animations);

    const total = elementsAnimations.length;

    const disposables: (() => void)[] = [];

    let index = 0;

    const proxySubjects = new Map<string, HTMLElement>();

    const isProxyProgress = (element: Element) => proxySubjects.has(element.id);

    for (const element of elements) {
      if (!(element instanceof HTMLElement)) {
        continue;
      }

      if (nonAnimatableTags.has(element.tagName)) {
        continue;
      }

      if (isProxySubjectOnly(element)) {
        proxySubjects.set(getProxySubjectId(element), element);
        continue;
      }

      for (const animation of action.animations) {
        if (isEnabled(animation.enabled) === false) {
          continue;
        }

        const timeline = getTimeline(
          action,
          element,
          index,
          total,
          proxySubjects
        );

        if (timeline === undefined) {
          return;
        }

        const keyframeEffectOptoins: KeyframeEffectOptions = {
          easing: animation.timing.easing,
          fill: animation.timing.fill,
          // composite: "replace",
        };

        const rangeStart = animation.timing.rangeStart
          ? getScrollRangeValue(
              animation.timing.rangeStart,
              element,
              index,
              total
            )
          : undefined;

        const rangeEnd = animation.timing.rangeEnd
          ? getScrollRangeValue(
              animation.timing.rangeEnd,
              element,
              index,
              total
            )
          : undefined;

        const keyframes = animation.keyframes.map((animationKeyframe) => {
          const keyframe: Keyframe = {
            offset: animationKeyframe.offset,
            // composite: "auto",
            // Probably having linear() easing we don't need easing per keyframe
            // easing: animationKeyframe.easing,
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
            keyframe[camelCase(property)] = toValue(value);
          }
          return keyframe;
        });

        let nativeAnimation;

        if (isProxyProgress(element)) {
          // Progress doesn’t animate anything. It’s used by underlying animations to track their progress,
          // so pass empty keyframes.
          nativeAnimation = element.animate([], {
            ...keyframeEffectOptoins,
            timeline,
            // @ts-expect-error missing in types
            rangeStart,
            rangeEnd,
            id: getAnimationId(id, animation.name ?? "-", index),
          });
        } else if (isProxySample(element)) {
          // Sample helps underlying animations compute properties at any progress.
          nativeAnimation = element.animate(keyframes, {
            easing: "linear",
            fill: "both",
            duration: 1000,
            id: getAnimationId(id, animation.name ?? "-", index),
          });
          nativeAnimation.pause();
        } else {
          nativeAnimation = element.animate(keyframes, {
            ...keyframeEffectOptoins,
            // Scroll dependent options
            timeline,
            // @ts-expect-error missing in types
            rangeStart,
            rangeEnd,
            id: getAnimationId(id, animation.name ?? "-", index),
          });
          index++;
        }

        disposables.push(() => {
          nativeAnimation.cancel();
        });
      }
    }

    return () => {
      disposables.forEach((dispose) => dispose());
    };
  }, [action, id, isEnabled]);

  return undefined;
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
const StylesBeforeAnimate = ({
  id,
  action,
}: {
  id: string;
  action: AnimationAction;
  reason: string;
}) => {
  const selector = createChildrenSelector(id, true);

  const animationsWithInitialStyles = action.animations.filter(
    (animation) =>
      animation.timing.fill === "backwards" || animation.timing.fill === "both"
  );

  let styleContent = "";

  const noscripStyleContent = `${selector} { animation: none; }`;

  const style = new Map<string, string>();

  for (const animation of animationsWithInitialStyles) {
    const styles = findKeyframeStylesWithZeroOffset(animation.keyframes);
    if (styles === undefined) {
      continue;
    }

    for (const [property, value] of Object.entries(styles)) {
      style.set(property, toValue(value));
    }
  }

  // We use animation to set initial styles to ensure the exact same behavior
  // (including specificity and keyframe composition) as the animation executed afterward.
  styleContent = `
    ${styleContent}

    @keyframes ws-scroll-animation-${id} {
      from {
        ${[...style.entries()].map(([property, value]) => `${property}:${value};`).join("\n")}
      }
    }

    @media (prefers-reduced-motion: no-preference) {
      ${selector} {
        animation-name: ws-scroll-animation-${id};
        animation-fill-mode: backwards;
        animation-play-state: paused;
        animation-duration: 1ms;
      }
    }
    `;

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: styleContent }} />
      <noscript>
        <style
          dangerouslySetInnerHTML={{ __html: noscripStyleContent }}
        ></style>
      </noscript>
    </>
  );
};

type AnimateChildrenProps = {
  debug?: boolean;
  children?: React.ReactNode;
  action?: AnimationAction;
  [animationCanPlayOnCanvasAttribute]?: boolean;
};

const handleGetDebugContent = (element: HTMLElement) => {
  const animationsProgress = element.getAnimations().map((anim) => ({
    name: getNameFromAninmationId(anim.id),
    progress: anim.effect?.getComputedTiming().progress,
  }));

  const textLines = animationsProgress.map(({ name, progress }) =>
    progress == null
      ? `${name}: idle`
      : `${name}: ${(progress * 100).toFixed(1)}%`
  );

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
      [animationCanPlayOnCanvasAttribute]: canPlayOnCanvas,
      ...props
    },
    ref
  ) => {
    const nakedId = useId();
    const id = escapeCssSpecifier(nakedId);
    const [updateKey, setUpdateKey] = useState(0);
    const [hardResetKey, setHardResetKey] = useState(0);
    const previousPinnedRef = useRef(action?.isPinned);
    const { renderer, breakpoints } = useContext(ReactSdkContext);
    const breakpointsRef = useRef(breakpoints);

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
      if (element.parentElement !== null) {
        observer.observe(element.parentElement, {
          childList: true,
          subtree: false,
        });
      }

      return () => {
        observer.disconnect();
      };
    }, [id, hardResetKey]);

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

    return (
      <>
        {action && canAnimate && (
          <ClientOnly
            fallback={
              <StylesBeforeAnimate
                id={id}
                action={action}
                reason="Client Only"
              />
            }
          >
            <Suspense
              fallback={
                <StylesBeforeAnimate
                  id={id}
                  action={action}
                  reason="Suspense"
                />
              }
            >
              <ErrorBoundary
                fallback={null}
                onError={(error) => {
                  console.error(`Polyfill loading error`, error);
                }}
              >
                <PolyfillLoader />
                {debug && <DebugDelayLoader />}
              </ErrorBoundary>
              <Animate
                key={`${updateKey}`}
                id={id}
                action={action}
                breakpoints={breakpoints}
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
          {...{ [componentAttributeId]: id }}
          {...props}
          style={isBannerVisible ? undefined : { display: "contents" }}
          key={hardResetKey}
        >
          {childrenToShow}
        </div>
      </>
    );
  }
);
