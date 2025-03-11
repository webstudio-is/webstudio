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
      "../polyfill/index.js"
    );
  }
  return clientPolyfillCache;
};

export const PolyfillLoader = () => {
  use(polyfill());
  return undefined;
};
