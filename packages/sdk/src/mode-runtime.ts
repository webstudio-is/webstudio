/**
 * Mode runtime for site-wide and section-scoped Webstudio modes.
 *
 * Each mode derives a `data-<name>` HTML attribute from its user-defined mode
 * name. Independent modes use separate attributes (for example `data-theme`,
 * `data-density`, `data-brand`) and can be active simultaneously.
 *
 * Client-side persistence uses `localStorage` under `MODE_STORAGE_KEY`.
 * Server-readable cookie persistence is tracked separately (#6830).
 */

export const MODE_STORAGE_KEY = "webstudio:modes" as const;

const RESERVED_ATTRIBUTE_PREFIXES = ["data-ws-", "data-radix-"] as const;
const VALID_ATTRIBUTE_PATTERN = /^data-[a-z][a-z0-9-]*$/;
const DISALLOWED_MODE_VALUE_CHARS = new Set([`"`, `'`, "\\", "[", "]"]);

/**
 * Derive a valid `data-*` attribute name from a user-defined mode name.
 * Returns `undefined` when the name cannot form a safe non-reserved attribute.
 */
export const deriveModeAttributeName = (
  modeName: string
): `data-${string}` | undefined => {
  const trimmed = modeName.trim().toLowerCase();
  if (trimmed.length === 0) {
    return undefined;
  }
  const withoutPrefix = trimmed.startsWith("data-")
    ? trimmed.slice("data-".length)
    : trimmed;
  const normalized = withoutPrefix
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  if (normalized.length === 0) {
    return undefined;
  }
  const attribute = `data-${normalized}` as `data-${string}`;
  if (VALID_ATTRIBUTE_PATTERN.test(attribute) === false) {
    return undefined;
  }
  if (
    RESERVED_ATTRIBUTE_PREFIXES.some((prefix) => attribute.startsWith(prefix))
  ) {
    return undefined;
  }
  return attribute;
};

export const isSafeModeAttributeValue = (value: string): boolean => {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed !== value) {
    return false;
  }
  for (let index = 0; index < trimmed.length; index += 1) {
    const code = trimmed.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return false;
    }
    const char = trimmed[index];
    if (char !== undefined && DISALLOWED_MODE_VALUE_CHARS.has(char)) {
      return false;
    }
  }
  return true;
};

export type ModeTarget = Element | null | undefined;
export type ModeTargetResolver = ModeTarget | (() => ModeTarget);

export type ModeUpdateOptions = {
  target?: ModeTarget;
  /**
   * Persist site-wide root mode changes to `localStorage`. Defaults to `true`
   * when no explicit `target` is passed; ignored for section-scoped targets.
   */
  persist?: boolean;
};

const resolveModeTarget = (target?: ModeTarget): Element | undefined => {
  if (target !== undefined) {
    return target ?? undefined;
  }
  if (typeof document !== "undefined") {
    return document.documentElement;
  }
};

const readPersistedModes = (): Record<string, string> => {
  if (typeof globalThis === "undefined") {
    return {};
  }
  try {
    const raw = globalThis.localStorage?.getItem(MODE_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return {};
    }
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      const attribute = deriveModeAttributeName(key);
      if (
        attribute !== undefined &&
        typeof value === "string" &&
        isSafeModeAttributeValue(value)
      ) {
        result[attribute] = value;
      }
    }
    return result;
  } catch {
    return {};
  }
};

const writePersistedModes = (modes: Record<string, string>) => {
  if (typeof globalThis === "undefined") {
    return;
  }
  try {
    if (Object.keys(modes).length === 0) {
      globalThis.localStorage?.removeItem(MODE_STORAGE_KEY);
    } else {
      globalThis.localStorage?.setItem(MODE_STORAGE_KEY, JSON.stringify(modes));
    }
  } catch {
    // Ignore storage quota or private-browsing failures.
  }
};

const requireAttributeName = (modeName: string): `data-${string}` => {
  const attribute = deriveModeAttributeName(modeName);
  if (attribute === undefined) {
    throw new RangeError(
      `Invalid mode name for data-* attribute: ${JSON.stringify(modeName)}`
    );
  }
  return attribute;
};

/**
 * Read the active value for a mode from `document.documentElement` (default)
 * or a specific section element.
 */
export const getMode = (
  modeName: string,
  target?: ModeTarget
): string | undefined => {
  const attribute = deriveModeAttributeName(modeName);
  if (attribute === undefined) {
    return undefined;
  }
  const value = resolveModeTarget(target)?.getAttribute(attribute);
  return value === null || value === undefined || value.length === 0
    ? undefined
    : value;
};

/**
 * Set or clear a mode attribute on `document.documentElement` (site-wide) or
 * a specific section element. Pass `null` or `undefined` to clear.
 */
export const setMode = (
  modeName: string,
  value: string | null | undefined,
  options?: ModeUpdateOptions
): string | undefined => {
  const attribute = requireAttributeName(modeName);
  const isSiteTarget = options?.target === undefined;
  const shouldPersist = isSiteTarget && options?.persist !== false;
  const element = resolveModeTarget(options?.target);

  if (value === null || value === undefined) {
    element?.removeAttribute(attribute);
    if (shouldPersist) {
      const persisted = readPersistedModes();
      delete persisted[attribute];
      writePersistedModes(persisted);
    }
    return undefined;
  }

  const trimmed = value.trim();
  if (isSafeModeAttributeValue(trimmed) === false) {
    throw new RangeError(
      `Invalid "${attribute}" value: ${JSON.stringify(value)}`
    );
  }
  element?.setAttribute(attribute, trimmed);
  if (shouldPersist) {
    const persisted = readPersistedModes();
    persisted[attribute] = trimmed;
    writePersistedModes(persisted);
  }
  return trimmed;
};

/**
 * Clear a mode attribute on `document.documentElement` or a specific section.
 */
export const clearMode = (
  modeName: string,
  options?: ModeUpdateOptions
): void => {
  setMode(modeName, undefined, options);
};

/**
 * Read all active non-reserved `data-*` mode attributes from the target element.
 */
export const getActiveModes = (target?: ModeTarget): Record<string, string> => {
  const element = resolveModeTarget(target);
  const result: Record<string, string> = {};
  if (element === undefined) {
    return result;
  }
  for (const attr of Array.from(element.attributes)) {
    const derived = deriveModeAttributeName(attr.name);
    if (
      derived !== undefined &&
      derived === attr.name &&
      isSafeModeAttributeValue(attr.value)
    ) {
      result[derived] = attr.value;
    }
  }
  return result;
};

/**
 * Apply optional site default modes and overlay any client-side persisted
 * `localStorage` selections onto `document.documentElement` (or `target`).
 */
export const restorePersistedModes = (
  defaultModes?: Readonly<Record<string, string>>,
  target?: ModeTarget
): Record<string, string> => {
  const element = resolveModeTarget(target);
  const applied: Record<string, string> = {};
  if (defaultModes !== undefined) {
    for (const [name, value] of Object.entries(defaultModes)) {
      const attribute = deriveModeAttributeName(name);
      if (attribute !== undefined && isSafeModeAttributeValue(value)) {
        element?.setAttribute(attribute, value);
        applied[attribute] = value;
      }
    }
  }
  if (target === undefined) {
    const persisted = readPersistedModes();
    for (const [attribute, value] of Object.entries(persisted)) {
      element?.setAttribute(attribute, value);
      applied[attribute] = value;
    }
  }
  return applied;
};

/**
 * Create a DOM event/action handler that sets or clears a mode site-wide or on
 * a resolved section element.
 */
export const createModeAction = (
  modeName: string,
  value: string | null | undefined,
  options?: { target?: ModeTargetResolver; persist?: boolean }
): (() => string | undefined) => {
  requireAttributeName(modeName);
  if (
    value !== null &&
    value !== undefined &&
    isSafeModeAttributeValue(value.trim()) === false
  ) {
    throw new RangeError(
      `Invalid mode value for "${modeName}": ${JSON.stringify(value)}`
    );
  }
  const hasExplicitTarget = options !== undefined && "target" in options;
  return () => {
    if (hasExplicitTarget === false) {
      return setMode(modeName, value, { persist: options?.persist });
    }
    const targetResolver = options.target;
    const resolvedTarget =
      typeof targetResolver === "function" ? targetResolver() : targetResolver;
    return setMode(modeName, value, {
      target: resolvedTarget ?? null,
      persist: false,
    });
  };
};

export type WebstudioModeApi = {
  readonly deriveAttributeName: typeof deriveModeAttributeName;
  readonly getMode: typeof getMode;
  readonly setMode: typeof setMode;
  readonly clearMode: typeof clearMode;
  readonly getActiveModes: typeof getActiveModes;
  readonly restorePersistedModes: typeof restorePersistedModes;
  readonly createModeAction: typeof createModeAction;
};

export const modeRuntimeApi: WebstudioModeApi = Object.freeze({
  deriveAttributeName: deriveModeAttributeName,
  getMode,
  setMode,
  clearMode,
  getActiveModes,
  restorePersistedModes,
  createModeAction,
});

type GlobalWithWebstudioModes = typeof globalThis & {
  WebstudioModes?: WebstudioModeApi;
};

/**
 * Expose the mode runtime API on `globalThis.WebstudioModes`
 * (`window.WebstudioModes` in browsers) for published sites and custom embeds.
 */
export const registerModeRuntimeApi = (
  globalTarget: GlobalWithWebstudioModes | undefined = typeof globalThis ===
  "undefined"
    ? undefined
    : (globalThis as GlobalWithWebstudioModes)
): WebstudioModeApi => {
  if (globalTarget !== undefined) {
    globalTarget.WebstudioModes = modeRuntimeApi;
  }
  return modeRuntimeApi;
};
