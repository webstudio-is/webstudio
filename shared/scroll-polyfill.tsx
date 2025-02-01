import { use } from "react";

let clientPolyfillCache: null | Promise<void> = null;

const fullfilledPromise = Promise.resolve();

export const isPolyfillRequired = typeof ViewTimeline === "undefined";

const polyfill = () => {
  if (!isPolyfillRequired) {
    return fullfilledPromise;
  }

  if (clientPolyfillCache === null) {
    clientPolyfillCache = import(
      // @ts-expect-error no types exists
      // "scroll-timeline-polyfill/dist/scroll-timeline.js"
      "scroll-timeline-polyfill/src/index.js"
    );
  }
  return clientPolyfillCache;
};

export const PolyfillLoader = () => {
  use(polyfill());
  return undefined;
};
