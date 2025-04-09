import { use, useEffect } from "react";

let clientPolyfillCache: null | Promise<void> = null;

export let isPolyfillRequired: boolean | undefined = undefined;

export const detectIsPolyfillRequired = async () => {
  if (typeof ViewTimeline === "undefined") {
    return true;
  }

  // https://issues.chromium.org/issues/403708813
  const regex = /134\.0\.0\.0/;
  const match = Boolean(navigator.userAgent.match(regex));

  // Check userAgent for Chrome 134
  if (!match) {
    // Not 134, no need in polyfill
    return false;
  }

  // If Chrome 134, try to get the full version using userAgentData (high-entropy)
  let fullVersion = null;

  if (navigator.userAgentData) {
    try {
      const data = await navigator.userAgentData.getHighEntropyValues([
        "fullVersionList",
      ]);

      const chromeEntry = data.fullVersionList?.find(
        (e) => e.brand === "Google Chrome" || e.brand === "Chromium"
      );

      fullVersion = chromeEntry?.version || null;
    } catch (e) {
      console.warn("Could not fetch full version:", e);
    }
  }

  if (fullVersion === null) {
    // Assume it's buggy Chrome 134
    return true;
  }

  // Check if the version is between
  const version = fullVersion.split(".").map((v) => parseInt(v, 10));

  // https://issues.chromium.org/issues/403708813
  // Chrome 134.0.6998.165 has no issues
  const from = [134, 0, 6998, 0];
  const to = [134, 0, 6998, 164];

  for (let i = 0; i < version.length; i++) {
    // If the version is out of range, we don't need polyfill
    if (version[i] < from[i]) {
      return false;
    }

    if (version[i] > to[i]) {
      return false;
    }
  }

  return true;
};

const polyfill = (isRequired: boolean) => {
  if (clientPolyfillCache !== null) {
    return clientPolyfillCache;
  }

  if (!isRequired) {
    clientPolyfillCache = Promise.resolve();
    return clientPolyfillCache;
  }

  clientPolyfillCache = import(
    // @ts-expect-error no types exists
    "../polyfill/index.js"
  );

  return clientPolyfillCache;
};

const isPolyfillRequiredPromise = detectIsPolyfillRequired();

isPolyfillRequiredPromise.then((isRequired) => {
  isPolyfillRequired = isRequired;
  if (typeof window !== "undefined") {
    // @ts-expect-error temporary solution
    window.__ws__tmp_isPolyfillRequired = isRequired;
  }
});

export const PolyfillLoader = () => {
  const isPolyfillRequired = use(isPolyfillRequiredPromise);
  use(polyfill(isPolyfillRequired));

  useEffect(() => {
    // Polyfill doesn't work well with BFCache in Chrome and FF
    // We are disabling BFCache for these browsers - Chrome 134.x.x.x and FF
    if (!isPolyfillRequired) {
      return;
    }

    const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);

    if (isSafari) {
      return;
    }

    const abortController = new AbortController();
    // Disable BFCache for Chrome with Polyfill and FF
    window.addEventListener("unload", () => {}, {
      signal: abortController.signal,
    });

    return () => {
      abortController.abort();
    };
  }, [isPolyfillRequired]);

  return undefined;
};
