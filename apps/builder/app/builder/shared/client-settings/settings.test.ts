import { expect, test, vi } from "vitest";
import { clientSettingsStorageKey } from "~/shared/color-scheme";

test("Style Manager keeps earlier widths and row order when saving and reloading the tab", async () => {
  const previous = localStorage.getItem(clientSettingsStorageKey);
  const propertySort = {
    '["project","a",null]': { mode: "manual", order: ["width", "display"] },
  };
  try {
    localStorage.setItem(
      clientSettingsStorageKey,
      JSON.stringify({
        styleManagerSidebarWidth: 345,
        styleManagerPropertyWidth: 260,
        styleManagerPropertySort: propertySort,
        navigatorLayout: "docked",
      })
    );
    const { getSetting, setSetting } = await import("./settings");
    const manager = getSetting("styleManager");
    expect(manager).toEqual({
      tab: "globalRoot",
      sidebarWidth: 345,
      propertyWidth: 260,
      propertySort,
    });
    setSetting("styleManager", { ...manager, tab: "tokens" });
    const saved = JSON.parse(localStorage.getItem(clientSettingsStorageKey)!);
    expect(
      Object.keys(saved).filter((key) => key.startsWith("styleManager"))
    ).toEqual(["styleManager"]);
    vi.resetModules();
    const reloaded = await import("./settings");
    expect(reloaded.getSetting("styleManager")).toEqual({
      ...manager,
      tab: "tokens",
    });
    expect(reloaded.getSetting("navigatorLayout")).toBe("docked");
  } finally {
    if (previous === null) {
      localStorage.removeItem(clientSettingsStorageKey);
    } else {
      localStorage.setItem(clientSettingsStorageKey, previous);
    }
  }
});
