import { observe } from "./observe";
import { rafInterval } from "./raf-interval";
import { isDurationEventAnimation } from "./is-duration-fix";

export const getAnimationProgress = (
  anim: Animation | undefined,
  timing = anim?.effect?.getComputedTiming()
) => {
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
  const progress = timing?.progress;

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
};

export const observeProgress = (
  wrapper: Element,
  animation: () => void,
  onVisibilityChange?: (visible: boolean) => void
) => {
  animation();

  let disposeRafInterval = () => {};

  const unobserve = observe(
    (visible) => {
      onVisibilityChange?.(visible);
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
};
