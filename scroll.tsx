import {
  forwardRef,
  Suspense,
  useId,
  useLayoutEffect,
  type ElementRef,
} from "react";
import { ErrorBoundary } from "react-error-boundary";
import { ClientOnly } from "./shared/client-only";
import { PolyfillLoader } from "./shared/scroll-polyfill";
import { DebugDelayLoader } from "./shared/debug-delay-loader";
import {
  escapeCssSpecifier,
  convertToSupportedRangeUnit,
} from "./shared/css-utils";
import type {
  AnimationAction,
  RangeUnitValue,
  ScrollNamedRange,
  ViewNamedRange,
} from "../src/shared/animation-types";
import { findKeyframeStylesWithZeroOffset } from "./shared/keyframes";
import { hyphenateProperty, toValue } from "@webstudio-is/css-engine";
import { getSourceElement, getSubjectElement } from "./shared/scroll";

const componentAttributeId = `data-ws-animate-id`;

const createSelector = (id: string) => `[${componentAttributeId}="${id}"] > *`;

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
  element: HTMLElement
) => {
  const elementFontSize = parseFloat(getComputedStyle(element).fontSize);

  const convertedValue = toValue(
    convertToSupportedRangeUnit(value, { elementFontSize })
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
      return `${name} ${convertedValue}`;

    default:
      name satisfies never;
  }
};

const getTimeline = (action: AnimationAction, element: HTMLElement) => {
  const type = action.type;
  switch (type) {
    case "scroll": {
      const source = getSourceElement(action.source ?? "root", element);

      if (source === undefined) {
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
        : element;

      if (subject === undefined) {
        return;
      }

      return new ViewTimeline({
        subject,
        axis: action.axis ?? "block",
      });
    }

    default:
      (type) satisfies never;
  }
};

const Animate = ({ id, action }: { id: string; action: AnimationAction }) => {
  useLayoutEffect(() => {
    const selector = createSelector(id);
    const elements = document.querySelectorAll(selector);

    if (elements.length === 0) {
      return;
    }

    const elementsAnimations =
      action.type === "scroll" // check type to avoid ts errors
        ? cartesian(Array.from(elements), action.animations)
        : cartesian(Array.from(elements), action.animations);

    const disposables = elementsAnimations
      .map(([element, animation]) => {
        if (element instanceof HTMLElement) {
          const timeline = getTimeline(action, element);

          if (timeline === undefined) {
            return;
          }

          const keyframeEffectOptoins: EffectTiming = {
            easing: animation.timing.easing,
            fill: animation.timing.fill,
          };

          const rangeStart = animation.timing.rangeStart
            ? getScrollRangeValue(animation.timing.rangeStart, element)
            : undefined;

          const rangeEnd = animation.timing.rangeEnd
            ? getScrollRangeValue(animation.timing.rangeEnd, element)
            : undefined;

          const keyframes = animation.keyframes.map((animationKeyframe) => {
            const keyframe: Keyframe = {
              offset: animationKeyframe.offset,
              composite: "auto",
              // Probably having linear() easing we don't need easing per keyframe
              // easing: animationKeyframe.easing,
            };

            for (const [property, value] of Object.entries(
              animationKeyframe.styles
            )) {
              keyframe[property] = toValue(value);
            }
            return keyframe;
          });

          const nativeAnimation = element.animate(keyframes, {
            ...keyframeEffectOptoins,
            // Scroll dependent options
            timeline,
            // @ts-expect-error missing in types
            rangeStart,
            rangeEnd,
          });

          return () => {
            nativeAnimation.cancel();
          };
        }
      })
      .filter((disposable) => disposable !== undefined);

    return () => {
      disposables.forEach((dispose) => dispose());
    };
  }, [action, id]);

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
}) => {
  const selector = createSelector(id);

  const animationsWithInitialStyles = action.animations.filter(
    (animation) =>
      animation.timing.fill === "backwards" || animation.timing.fill === "both"
  );

  let styleContent = "";

  let animationId = 0;
  for (const animation of animationsWithInitialStyles) {
    const styles = findKeyframeStylesWithZeroOffset(animation.keyframes);
    if (styles === undefined) {
      continue;
    }

    const style = Object.entries(styles).map(
      ([property, value]) => `${hyphenateProperty(property)}:${toValue(value)};`
    );

    // We use animation to set initial styles to ensure the exact same behavior
    // (including specificity and keyframe composition) as the animation executed afterward.
    styleContent = `
    ${styleContent}

    @keyframes ws-scroll-animation-${id}-${animationId} {
      from {
        ${style}
        composite: auto;
      }
    }

    ${selector} {
      animation-name: ws-scroll-animation-${id}-${animationId};
      animation-fill-mode: backwards;
      animation-play-state: paused;
      animation-duration: 1ms;

    }
    `;
    animationId++;
  }

  return <style dangerouslySetInnerHTML={{ __html: styleContent }} />;
};

type ScrollProps = {
  debug?: boolean;
  children?: React.ReactNode;
  action: AnimationAction;
};

// @todo: With high probablity it will be unified animation object
export const Scroll = forwardRef<ElementRef<"div">, ScrollProps>(
  ({ debug = false, children, action }, ref) => {
    const nakedId = useId();
    const id = escapeCssSpecifier(nakedId);

    return (
      <>
        <ClientOnly fallback={<StylesBeforeAnimate id={id} action={action} />}>
          <Suspense fallback={<StylesBeforeAnimate id={id} action={action} />}>
            <ErrorBoundary
              fallback={null}
              onError={(error) => {
                console.error(`Polyfill loading error`, error);
              }}
            >
              <PolyfillLoader />
              {debug && <DebugDelayLoader />}
            </ErrorBoundary>
            <Animate id={id} action={action} />
          </Suspense>
        </ClientOnly>
        <div
          ref={ref}
          {...{ [componentAttributeId]: id }}
          style={{ display: "contents" }}
        >
          {children}
        </div>
      </>
    );
  }
);
