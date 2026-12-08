import {
  THEME_ATTRIBUTE_NAME,
  isSafeThemeAttributeValue,
} from "./schema/style-manager";

export type ThemeTarget = Element | null | undefined;
export type ThemeTargetResolver = ThemeTarget | (() => ThemeTarget);

const resolveThemeTarget = (target?: ThemeTarget): Element | undefined => {
  if (target !== undefined) {
    return target ?? undefined;
  }
  if (typeof document !== "undefined") {
    return document.documentElement;
  }
};

/**
 * Read the active `data-theme` attribute value from the document root (`<html>`
 * when `target` is omitted) or from a specific section element.
 */
export const getTheme = (target?: ThemeTarget): string | undefined => {
  const element = resolveThemeTarget(target);
  const value = element?.getAttribute(THEME_ATTRIBUTE_NAME);
  if (value === null || value === undefined || value.length === 0) {
    return undefined;
  }
  return value;
};

/**
 * Set or clear the fixed `data-theme` attribute on the document root (`<html>`
 * when `target` is omitted) or on a provided section element.
 *
 * DOM-only (no `localStorage` or cookie persistence). Pass `null` or
 * `undefined` to clear `data-theme`. Throws a `RangeError` if a provided theme
 * name fails `isSafeThemeAttributeValue` validation.
 */
export const setTheme = (
  themeName: string | null | undefined,
  target?: ThemeTarget
): string | undefined => {
  const element = resolveThemeTarget(target);
  if (themeName === null || themeName === undefined) {
    element?.removeAttribute(THEME_ATTRIBUTE_NAME);
    return undefined;
  }
  const trimmed = themeName.trim();
  if (isSafeThemeAttributeValue(trimmed) === false) {
    throw new RangeError(
      `Invalid "${THEME_ATTRIBUTE_NAME}" value: ${JSON.stringify(themeName)}`
    );
  }
  element?.setAttribute(THEME_ATTRIBUTE_NAME, trimmed);
  return trimmed;
};

/**
 * Clear the fixed `data-theme` attribute on the document root (`<html>` when
 * `target` is omitted) or on a provided section element.
 */
export const clearTheme = (target?: ThemeTarget): void => {
  resolveThemeTarget(target)?.removeAttribute(THEME_ATTRIBUTE_NAME);
};

/**
 * Create a DOM-only event/action handler that sets or clears `data-theme` on
 * the document root (when `target` is omitted) or on a resolved section element.
 */
export const createThemeAction = (
  themeName: string | null | undefined,
  target?: ThemeTargetResolver
): (() => string | undefined) => {
  if (
    themeName !== null &&
    themeName !== undefined &&
    isSafeThemeAttributeValue(themeName.trim()) === false
  ) {
    throw new RangeError(
      `Invalid "${THEME_ATTRIBUTE_NAME}" value: ${JSON.stringify(themeName)}`
    );
  }
  return () => {
    const resolvedTarget = typeof target === "function" ? target() : target;
    return setTheme(themeName, resolvedTarget);
  };
};

export type WebstudioThemeApi = {
  readonly attributeName: typeof THEME_ATTRIBUTE_NAME;
  readonly getTheme: typeof getTheme;
  readonly setTheme: typeof setTheme;
  readonly clearTheme: typeof clearTheme;
  readonly createThemeAction: typeof createThemeAction;
};

export const themeRuntimeApi: WebstudioThemeApi = Object.freeze({
  attributeName: THEME_ATTRIBUTE_NAME,
  getTheme,
  setTheme,
  clearTheme,
  createThemeAction,
});

type GlobalWithWebstudioTheme = typeof globalThis & {
  WebstudioTheme?: WebstudioThemeApi;
};

/**
 * Expose the DOM-only theme runtime API on `globalThis.WebstudioTheme`
 * (`window.WebstudioTheme` in browsers) for published sites and custom embeds.
 */
export const registerThemeRuntimeApi = (
  globalTarget: GlobalWithWebstudioTheme | undefined = typeof globalThis ===
  "undefined"
    ? undefined
    : (globalThis as GlobalWithWebstudioTheme)
): WebstudioThemeApi => {
  if (globalTarget !== undefined) {
    globalTarget.WebstudioTheme = themeRuntimeApi;
  }
  return themeRuntimeApi;
};
