import { forwardRef, useEffect, useId, useRef, useState } from "react";
import {
  noInitialAnimationProps,
  proxySubjectFor,
  proxySubjectForSelector,
  sampleAnimation,
  type Progress,
} from "./proxy-helpers";
import { escapeCssSpecifier } from "./css-utils";
import { observe } from "./observe";
import { rafInterval } from "./raf-interval";
import { shallowEqual } from "shallow-equal";
import { atom, type Atom } from "nanostores";
import { isDurationEventAnimation } from "./is-duration-fix";

type AnimateProxyProps = {
  children: (
    $progress: Atom<Progress>,
    $visible: Atom<boolean>,
    getStyle: (
      progress: Progress,
      progressPrecision: number
    ) => Record<string, string>
  ) => React.ReactNode;
};

const css = String.raw;

export const AnimateProxy = forwardRef<HTMLDivElement, AnimateProxyProps>(
  ({ children, ...subjectProps }, ref) => {
    const animProgressRef = useRef<HTMLDivElement>(null);
    const animSampleRef = useRef<HTMLDivElement>(null);
    const nakedId = useId();
    const id = escapeCssSpecifier(nakedId);
    const idSampleAnim = `${id}-sample`;
    const [styleCache] = useState(
      () => new Map<string, Record<string, string>>()
    );

    const [style] = useState(
      () => css`
        #${id} {
          position: fixed;
          visibility: hidden;
          pointer-events: none;
          top: -10000px;
          right: 10000px;
          contain: strict;
        }

        #${idSampleAnim} {
          position: fixed;
          visibility: hidden;
          pointer-events: none;
          top: -9000px;
          right: 9000px;
          willchange: translate, scale, opacity;
          contain: strict;
        }
      `
    );

    const [getStyles] = useState(
      () => (progress: Progress, progressPrecision: number) => {
        if (!animSampleRef.current) {
          return {};
        }
        return sampleAnimation(
          progress,
          animSampleRef.current,
          styleCache,
          progressPrecision
        );
      }
    );

    const [$progress] = useState(() => atom<Progress>([]));
    const [$visible] = useState(() => atom<boolean>(false));

    useEffect(() => {
      const wrapper = document.querySelector(proxySubjectForSelector(id));
      if (wrapper === null) {
        return;
      }

      let previousAnimations: Animation[] = [];
      let previousProgress: Progress = [];
      let previousPlayStates: AnimationPlayState[] = [];

      const animation = () => {
        if (!animProgressRef.current) {
          return;
        }

        if (!animSampleRef.current) {
          return;
        }

        const animations = animProgressRef.current.getAnimations();

        const animationsHasChanged = !shallowEqual(
          previousAnimations,
          animations
        );

        previousAnimations = animations;

        const playStates = animations.map((anim) => anim.playState);

        const playStatesHasChanged = !shallowEqual(
          previousPlayStates,
          playStates
        );
        previousPlayStates = playStates;

        if (animationsHasChanged) {
          styleCache.clear();
        }

        const sampleAnimations = animSampleRef.current.getAnimations();

        const progress =
          sampleAnimations?.map((sampleAnim) => {
            // Safari and Firefox use a polyfill for ViewTimeline animations.
            // Unlike Chrome and the spec, they remove non-running animations from the element's animations.
            // The polyfill uses regular animations, which are removed when they finish.
            // To prevent this, we use a sample animation list kept from removal by setting the fill mode to "both".
            const sameIdAnimations = animations.filter(
              ({ id }) => id === sampleAnim.id
            );
            const anim =
              sameIdAnimations.findLast(
                (animation) => isDurationEventAnimation(animation) === false
              ) ?? sameIdAnimations.at(-1);

            if (anim === undefined) {
              return;
            }

            // The issue happens when animated text starts on the screen with some progress.
            // Due to [the HTML processing model](https://www.w3.org/TR/scroll-animations-1/#html-processing-model-event-loop),
            // some ViewTimeline animations are created with a `null` progress value.
            // Even though computed styles show that keyframes aren’t applied,
            // Chrome (it feels like) freezes the animated element's styles until progress is resolved.
            // In our case, this usually means keeping the initial styles.

            // Since we proxy animations to children using styles,
            // flickering can occur on creation.
            // This fix aligns with Chrome’s behavior by setting progress to `0` in some cases.
            const fill = anim.effect?.getTiming().fill;
            const playState = anim.playState;
            const progress = anim.effect?.getComputedTiming().progress;

            if (
              playState === "running" &&
              // see StylesBeforeAnimate at ../animate-children.tsx
              (fill === "backwards" || fill === "both") &&
              progress === null
            ) {
              return 0;
            }

            if (isDurationEventAnimation(anim)) {
              // This prevents visual glitches in Safari for Duration Event Animations on reload.
              // To reproduce, run fixtures/webstudio-features,
              // open http://localhost:5173/text-duration,
              // reload in Safari, and observe occasional visual glitches.
              return playState === "running" ? 0 : undefined;
            }

            return progress ?? undefined;
          }) ?? undefined;

        const progressHasChanged = !shallowEqual(previousProgress, progress);
        previousProgress = progress;

        if (
          animationsHasChanged ||
          progressHasChanged ||
          playStatesHasChanged
        ) {
          $progress.set(progress);
        }
      };

      animation();

      let disposeRafInterval = () => {};

      const unobserve = observe(
        (visible) => {
          disposeRafInterval();

          if (visible) {
            disposeRafInterval = rafInterval(animation);
          }
        },
        wrapper,
        `${Math.round(Math.max(window.innerWidth / 2, window.innerHeight / 2))}px`
      );

      return () => {
        unobserve();
        disposeRafInterval();
      };
    }, [$progress, id, styleCache]);

    useEffect(() => {
      const wrapper = document.querySelector(proxySubjectForSelector(id));
      if (wrapper === null) {
        return;
      }

      const unobserve = observe(
        (visible) => {
          $visible.set(visible);
        },
        wrapper,
        `0px`
      );

      return () => {
        unobserve();
      };
    }, [$visible, id]);

    /**
     * During the RAF cycle, animation progress is read from `animProgressRef`
     * and passed through the `$progress` atom for efficiency (up to 8x faster on Safari and Firefox).
     * The child component transforms this progress and calls `getStyles`,
     * which samples animation styles using the `animSampleRef` element to ensure accurate values,
     * especially with non-linear easing.
     */
    return (
      <>
        {/*
          We can’t use a Proxy wrapper with display: contents because the view animation
          depends on the element’s size, and this element is used as the subject for the following div.
        */}
        <div ref={ref} {...proxySubjectFor(id)} {...subjectProps}>
          {children($progress, $visible, getStyles)}
        </div>
        <style dangerouslySetInnerHTML={{ __html: style }} />
        {/* The element used to read effect.getComputedTiming().progress */}
        <div
          id={id}
          ref={animProgressRef}
          inert={"true" as unknown as true}
          {...noInitialAnimationProps}
        ></div>
        {/*
          The element used to read animation samples.
          We can’t use the animProgressRef element for sampling
          because effect.getComputedTiming().progress is read-only.
          The only mathematically correct solution is to use an additional
          linear animation and set currentTime = "computed progress"
          to get correct styles at computed progress values.
          Computed progress is nonlinear because it depends on easing.
          For example, with easeIn easing at 50% coverage, the computed progress is approximately 0.315.
          Using a linear version of the same animation, we can set currentTime = 0.315 * duration
          to get styles identical to the easeIn animation at that point.
        */}
        <div
          id={idSampleAnim}
          ref={animSampleRef}
          inert={"true" as unknown as true}
          {...noInitialAnimationProps}
        ></div>
      </>
    );
  }
);
