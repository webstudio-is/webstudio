import { atom } from "nanostores";
import { z } from "zod";
import { sidebarPanelNames } from "~/builder/sidebar-left/types";
import {
  clientSettingsStorageKey,
  colorSchemePreferences,
  parseColorSchemeCookie,
} from "~/shared/color-scheme";

const userSettings = z.object({
  navigatorLayout: z.enum(["docked", "undocked"]).default("undocked"),
  stylePanelMode: z.enum(["default", "focus", "advanced"]).default("default"),
  stickyAdvancedSection: z.boolean().default(false),
  showCascadedStyles: z.boolean().default(true),
  showPresetStyles: z.boolean().default(false),
  showGlobalVariables: z.boolean().default(false),
  showGlobalKeyframes: z.boolean().default(false),
  styleManager: z
    .object({
      tab: z.enum(["globalRoot", "localStyles", "tokens"]).catch("globalRoot"),
      // Named groups already store their order in the project. Only loose rows
      // need an explicit order here. Missing entries use alphabetical sorting.
      propertySort: z
        .record(
          z.string(),
          z.object({
            mode: z.literal("manual"),
            order: z.array(z.string()).optional(),
          })
        )
        .default({}),
      propertyWidth: z.number().positive().default(214),
      sidebarWidth: z.number().positive().default(288),
    })
    .prefault({ tab: "globalRoot" }),
  sidebarPanelWidths: z
    .partialRecord(z.enum(sidebarPanelNames), z.number())
    .default({}),
  lastDashboardSearch: z.string().default(""),
  lastAssetFolderIds: z.record(z.string(), z.string()).default({}),
  colorScheme: z.enum(colorSchemePreferences).default("system"),
});
const persistedUserSettings = userSettings.omit({ colorScheme: true });

export type Settings = z.infer<typeof userSettings>;

const defaultSettings = userSettings.parse({});

const read = (): Settings => {
  let settings = defaultSettings;
  let settingsString;
  try {
    settingsString = localStorage.getItem(clientSettingsStorageKey);
  } catch {
    // We don't need to handle this one.
  }

  if (settingsString != null) {
    try {
      const stored = JSON.parse(settingsString);
      // Earlier versions stored Style Manager preferences as separate keys.
      settings = userSettings.parse({
        ...stored,
        styleManager: {
          propertySort: stored.styleManagerPropertySort,
          propertyWidth: stored.styleManagerPropertyWidth,
          sidebarWidth: stored.styleManagerSidebarWidth,
          ...stored.styleManager,
        },
      });
    } catch (error) {
      if (error instanceof Error) {
        console.error({
          message: "Bad user settings in local storage",
          extras: {
            error: error.message,
          },
        });
      }
    }
  }

  const sharedColorScheme =
    typeof document === "undefined"
      ? undefined
      : parseColorSchemeCookie(document.cookie);
  return sharedColorScheme === undefined
    ? settings
    : { ...settings, colorScheme: sharedColorScheme };
};

const write = (settings: Settings) => {
  localStorage.setItem(
    clientSettingsStorageKey,
    JSON.stringify(persistedUserSettings.parse(settings))
  );
};

const initialSettings = read();

export const $settings = atom<Settings>(initialSettings);

export const setSetting = <Name extends keyof Settings>(
  name: Name,
  value: Settings[Name]
) => {
  const settings = $settings.get();
  if (settings[name] === value) {
    return;
  }
  const nextSettings = { ...settings, [name]: value };
  $settings.set(nextSettings);
  write(nextSettings);
};

export const getSetting = <Name extends keyof Settings>(name: Name) => {
  return $settings.get()[name];
};

export const synchronizeColorScheme = () => {
  const colorScheme = parseColorSchemeCookie(document.cookie);
  if (colorScheme !== undefined) {
    setSetting("colorScheme", colorScheme);
  }
};
