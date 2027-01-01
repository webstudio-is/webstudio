import { describe, expect, test, beforeEach, afterEach } from "vitest";
import {
  MODE_STORAGE_KEY,
  clearMode,
  createModeAction,
  deriveModeAttributeName,
  getActiveModes,
  getMode,
  isSafeModeAttributeValue,
  registerModeRuntimeApi,
  restorePersistedModes,
  setMode,
} from "./mode-runtime";

const createFakeElement = () => {
  const attrs = new Map<string, string>();
  return {
    getAttribute: (name: string) => attrs.get(name) ?? null,
    setAttribute: (name: string, value: string) => {
      attrs.set(name, value);
    },
    removeAttribute: (name: string) => {
      attrs.delete(name);
    },
    get attributes() {
      return Array.from(attrs.entries()).map(([name, value]) => ({
        name,
        value,
      }));
    },
  } as unknown as Element;
};

describe("mode-runtime", () => {
  const storageMap = new Map<string, string>();
  const originalLocalStorage = globalThis.localStorage;
  const originalDocument = globalThis.document;
  let fakeRoot: Element;

  beforeEach(() => {
    storageMap.clear();
    fakeRoot = createFakeElement();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => storageMap.get(key) ?? null,
        setItem: (key: string, value: string) => {
          storageMap.set(key, value);
        },
        removeItem: (key: string) => {
          storageMap.delete(key);
        },
      },
    });
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: { documentElement: fakeRoot },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: originalLocalStorage,
    });
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: originalDocument,
    });
  });

  test("derives validated data-* attribute names and rejects reserved or invalid names", () => {
    expect(deriveModeAttributeName("Theme")).toBe("data-theme");
    expect(deriveModeAttributeName("Color Scheme")).toBe("data-color-scheme");
    expect(deriveModeAttributeName("data-brand")).toBe("data-brand");
    expect(deriveModeAttributeName("ws-id")).toBeUndefined();
    expect(deriveModeAttributeName("data-ws-project")).toBeUndefined();
    expect(deriveModeAttributeName("radix-popper")).toBeUndefined();
    expect(deriveModeAttributeName("123invalid")).toBeUndefined();
    expect(deriveModeAttributeName("   ")).toBeUndefined();
  });

  test("validates safe attribute values", () => {
    expect(isSafeModeAttributeValue("dark")).toBe(true);
    expect(isSafeModeAttributeValue("high-contrast")).toBe(true);
    expect(isSafeModeAttributeValue("")).toBe(false);
    expect(isSafeModeAttributeValue(" dark ")).toBe(false);
    expect(isSafeModeAttributeValue('dark"foo')).toBe(false);
    expect(isSafeModeAttributeValue("dark]foo")).toBe(false);
    expect(isSafeModeAttributeValue("dark\\foo")).toBe(false);
  });

  test("sets, reads, clears, and persists independent site-wide modes in localStorage", () => {
    setMode("theme", "dark");
    setMode("density", "compact");

    expect(getMode("theme")).toBe("dark");
    expect(getMode("density")).toBe("compact");
    expect(getActiveModes()).toEqual({
      "data-theme": "dark",
      "data-density": "compact",
    });
    expect(JSON.parse(storageMap.get(MODE_STORAGE_KEY) ?? "{}")).toEqual({
      "data-theme": "dark",
      "data-density": "compact",
    });

    clearMode("theme");
    expect(getMode("theme")).toBeUndefined();
    expect(getMode("density")).toBe("compact");
    expect(JSON.parse(storageMap.get(MODE_STORAGE_KEY) ?? "{}")).toEqual({
      "data-density": "compact",
    });
  });

  test("supports section-scoped targets without polluting site localStorage", () => {
    const section = createFakeElement();
    setMode("theme", "dark");
    setMode("theme", "light", { target: section });

    expect(getMode("theme")).toBe("dark");
    expect(getMode("theme", section)).toBe("light");
    expect(JSON.parse(storageMap.get(MODE_STORAGE_KEY) ?? "{}")).toEqual({
      "data-theme": "dark",
    });
  });

  test("restores site defaults overlaid by localStorage preferences", () => {
    storageMap.set(MODE_STORAGE_KEY, JSON.stringify({ "data-theme": "dark" }));
    const applied = restorePersistedModes({
      theme: "light",
      density: "comfortable",
    });
    expect(applied).toEqual({
      "data-theme": "dark",
      "data-density": "comfortable",
    });
    expect(getMode("theme")).toBe("dark");
    expect(getMode("density")).toBe("comfortable");
  });

  test("creates mode actions and registers global WebstudioModes API", () => {
    const section = createFakeElement();
    const action = createModeAction("brand", "acme", { target: () => section });
    expect(action()).toBe("acme");
    expect(getMode("brand", section)).toBe("acme");

    const host: { WebstudioModes?: unknown } = {};
    const api = registerModeRuntimeApi(host as never);
    expect(host.WebstudioModes).toBe(api);
    expect(() => setMode("theme", 'bad"val')).toThrow(RangeError);
  });
});
