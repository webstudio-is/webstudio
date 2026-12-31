import { easeOutCubic } from "./easings";

type Update = (now: number, reset: boolean) => boolean;

const sources = new WeakMap<Element, ReturnType<typeof createSource>>();

// All smoothed entries on the same scroller share one frame and one observer.
const createSource = (source: Element) => {
  const updates = new Map<Update, Element | undefined>();
  const events = source === document.scrollingElement ? document : source;
  let frame: number | undefined;
  let reset = false;
  const schedule = () => {
    if (frame !== undefined || updates.size === 0) {
      return;
    }
    frame = requestAnimationFrame((now) => {
      frame = undefined;
      for (const update of updates.keys()) {
        if (update(now, reset)) {
          schedule();
        }
      }
      reset = false;
    });
  };
  const resync = () => {
    reset = true;
    schedule();
  };
  const observer = new ResizeObserver(() => {
    if (frame === undefined) {
      resync();
    }
  });
  observer.observe(source);
  // Like the polyfill, track content resizing inside a fixed scrollport.
  for (const child of source.children) {
    observer.observe(child);
  }
  events.addEventListener("scroll", schedule);
  window.addEventListener("resize", resync);
  document.addEventListener("visibilitychange", resync);
  return {
    schedule,
    add(update: Update, subject?: Element) {
      updates.set(update, subject);
      if (subject) {
        observer.observe(subject);
      }
    },
    remove(update: Update) {
      const subject = updates.get(update);
      updates.delete(update);
      if (updates.size > 0) {
        if (
          subject &&
          subject.parentElement !== source &&
          !Array.from(updates.values()).includes(subject)
        ) {
          observer.unobserve(subject);
        }
        return;
      }
      observer.disconnect();
      events.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", resync);
      document.removeEventListener("visibilitychange", resync);
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
      sources.delete(source);
    },
  };
};

// Seek the same scroll timeline in percentages, before WAAPI applies
// iterations, direction and easing. Effect progress would wrap on repeats.
export const smoothScrollAnimation = (
  animation: Animation,
  tracker: Animation,
  getDuration: () => number
) => {
  // Keep the range tracker out of getAnimations() and the helper progress list.
  (tracker.effect as KeyframeEffect).target = null;
  const timeline = tracker.timeline as ScrollTimeline & {
    source: Element | null;
    subject?: Element;
  };
  const { source, subject } = timeline;
  if (!source) {
    return () => tracker.cancel();
  }
  let driver = sources.get(source);
  if (!driver) {
    driver = createSource(source);
    sources.set(source, driver);
  }
  let displayed: number | undefined;
  let start = 0;
  let target = 0;
  let changedAt = 0;

  const update: Update = (now, reset) => {
    const time = tracker.currentTime as CSSUnitValue | null;
    if (time === null || !Number.isFinite(time.value)) {
      return false;
    }
    // Another entry on this source may still be catching up.
    if (!reset && displayed === target && target === time.value) {
      return false;
    }
    if (displayed === undefined || reset) {
      animation.pause();
      displayed = target = time.value;
    }
    const duration = getDuration();
    if (duration <= 0 || !Number.isFinite(duration)) {
      displayed = target = time.value;
    } else if (displayed !== target) {
      const elapsed = (now - changedAt) / duration;
      displayed =
        elapsed >= 1
          ? target
          : start + (target - start) * easeOutCubic(elapsed);
    }
    if (target !== time.value) {
      start = displayed;
      target = time.value;
      changedAt = now;
    }
    animation.currentTime = CSS.percent(displayed);
    return displayed !== target;
  };
  driver.add(update, subject);
  // Chromium doesn't resolve the range until the first layout.
  tracker.ready.then(driver.schedule, () => {});
  return () => {
    driver.remove(update);
    tracker.cancel();
  };
};
