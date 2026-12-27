import { kebabCase } from "change-case";

const subjectForDataAttribute = `data-ws-subject-for`;

export const proxySubjectFor = (id: string) => ({
  [subjectForDataAttribute]: id,
});

export const proxySubjectForSelector = (id: string) =>
  `[${subjectForDataAttribute}="${id}"]`;

export const isProxySubjectOnly = (element: Element) => {
  return element.hasAttribute(subjectForDataAttribute);
};

export const getProxySubjectId = (element: Element) => {
  return element.getAttribute(subjectForDataAttribute) ?? "-";
};

export const getProxySampleId = (id: string) => `${id}-sample`;

export const isProxySample = (element: Element) => {
  return element.id.endsWith("-sample");
};

export const noInitialAnimationAttribute = "data-ws-no-initial-animation";

/**
 * Skipping initial animations for progress and sample elements
 * to prevent potential caching issues, though no real cases were observed.
 */
export const noInitialAnimationProps = {
  [noInitialAnimationAttribute]: "",
};

export type Progress = (number | undefined)[];

// KeyframeEffect returns JS property keys, while getPropertyValue and
// setProperty expect CSS names. Custom properties are case-sensitive.
const getSampleProperty = (key: string) => {
  if (key.startsWith("-")) {
    return key;
  }
  if (key === "cssOffset") {
    return "offset";
  }
  if (key === "cssFloat") {
    return "float";
  }
  const name = kebabCase(key, { locale: false });
  if (
    name.startsWith("webkit-") ||
    name.startsWith("moz-") ||
    name.startsWith("ms-") ||
    name.startsWith("o-")
  ) {
    return "-" + name;
  }
  return name;
};

let hit = 0;
let miss = 0;

// For caching purposes
const round = (v: number, progressPrecision: number) => {
  const factor = Math.pow(10, progressPrecision);
  return Math.round(v * factor) / factor;
};

// NOTE: Sampling performance can be improved (potentialy) by using multiple sampling elements,
// and separating the animation sampling cycle from the properties read cycle.
export const sampleAnimation = (
  rawProgress: Progress,
  sampleElement: HTMLElement,
  cache: Map<string, Record<string, string>>,
  progressPrecision: number
) => {
  const progress = rawProgress.map((v) =>
    v !== undefined ? round(v, progressPrecision) : undefined
  );

  const cacheKey = progress.join(",");
  if (cache.has(cacheKey)) {
    hit++;
    return cache.get(cacheKey)!;
  }

  miss++;
  /*
  if (miss % 100 === 0) {
    console.info("hit", hit, "miss", miss);
  }
  */
  const effects = new Map<number, AnimationEffect | null>();
  const animations = sampleElement.getAnimations();
  const props = new Set<string>();
  for (let i = 0; i < animations.length; i++) {
    const anim = animations[i];

    const timing = progress[i];

    if (timing === undefined) {
      effects.set(i, anim.effect);
      anim.effect = null;
      continue;
    }

    anim.currentTime = 1000 * timing;

    const effect = anim.effect;

    if (effect instanceof KeyframeEffect) {
      const properties = effect
        .getKeyframes()
        .flatMap((frame) => Object.keys(frame));

      for (const prop of properties) {
        if (
          !["offset", "easing", "composite", "computedOffset"].includes(prop)
        ) {
          props.add(getSampleProperty(prop));
        }
      }
    }
  }

  const computedStyles = getComputedStyle(sampleElement);
  const result: Record<string, string> = {};

  for (const prop of props) {
    result[prop] = computedStyles.getPropertyValue(prop);
  }

  // Restore the effects
  for (const [i, effect] of effects) {
    const anim = animations[i];
    if (anim === undefined) {
      continue;
    }
    anim.effect = effect;
  }

  cache.set(cacheKey, result);
  return result;
};
