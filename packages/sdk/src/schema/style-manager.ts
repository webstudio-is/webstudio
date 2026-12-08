import { z } from "zod";

/**
 * Fixed HTML attribute used for Webstudio theme activation (site-wide on
 * document root `<html>` or scoped to a selected section element). Its
 * validated value derives directly from the unique theme name and updates on
 * rename.
 */
export const THEME_ATTRIBUTE_NAME = "data-theme" as const;

const disallowedThemeValueChars = new Set([`"`, `'`, "\\", "[", "]"]);

export const isSafeThemeAttributeValue = (value: string): boolean => {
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
    if (char !== undefined && disallowedThemeValueChars.has(char)) {
      return false;
    }
  }
  return true;
};

export const styleManagerGroupId = z.string().min(1);
export const styleManagerThemeId = z.string().min(1);

export const styleManagerGroup = z.object({
  id: styleManagerGroupId,
  name: z.string().trim().min(1),
  tokenIds: z.array(z.string().min(1)),
});

export type StyleManagerGroup = z.infer<typeof styleManagerGroup>;

export const styleManagerTheme = z.object({
  id: styleManagerThemeId,
  name: z.string().trim().min(1),
  tokenIds: z.array(z.string().min(1)),
});

export type StyleManagerTheme = z.infer<typeof styleManagerTheme>;

export const styleManagerData = z
  .object({
    groups: z.array(styleManagerGroup),
    themes: z.array(styleManagerTheme),
    activeThemeId: styleManagerThemeId.optional(),
  })
  .superRefine((data, context) => {
    const groupIds = new Set<string>();
    const groupNames = new Set<string>();
    for (const [index, group] of data.groups.entries()) {
      if (groupIds.has(group.id)) {
        context.addIssue({
          code: "custom",
          path: ["groups", index, "id"],
          message: "Duplicate style group id",
        });
      }
      groupIds.add(group.id);
      const normalizedName = group.name.trim().toLowerCase();
      if (groupNames.has(normalizedName)) {
        context.addIssue({
          code: "custom",
          path: ["groups", index, "name"],
          message: "Duplicate style group name",
        });
      }
      groupNames.add(normalizedName);
    }

    const themeIds = new Set<string>();
    const themeNames = new Set<string>();
    for (const [index, theme] of data.themes.entries()) {
      if (themeIds.has(theme.id)) {
        context.addIssue({
          code: "custom",
          path: ["themes", index, "id"],
          message: "Duplicate theme id",
        });
      }
      themeIds.add(theme.id);
      if (isSafeThemeAttributeValue(theme.name) === false) {
        context.addIssue({
          code: "custom",
          path: ["themes", index, "name"],
          message: `Theme name must be a valid "${THEME_ATTRIBUTE_NAME}" attribute value`,
        });
      }
      const normalizedName = theme.name.trim().toLowerCase();
      if (themeNames.has(normalizedName)) {
        context.addIssue({
          code: "custom",
          path: ["themes", index, "name"],
          message: "Duplicate theme name",
        });
      }
      themeNames.add(normalizedName);
    }

    if (
      data.activeThemeId !== undefined &&
      themeIds.has(data.activeThemeId) === false
    ) {
      context.addIssue({
        code: "custom",
        path: ["activeThemeId"],
        message: "Active theme id must reference an existing theme",
      });
    }
  });

export type StyleManagerData = z.infer<typeof styleManagerData>;

export const createEmptyStyleManagerData = (): StyleManagerData => ({
  groups: [],
  themes: [],
});

export const parseStyleManagerData = (value: unknown): StyleManagerData => {
  if (value === undefined || value === null) {
    return createEmptyStyleManagerData();
  }
  return styleManagerData.parse(value);
};

export const getThemeAttributeSelector = (themeValue: string): string =>
  `[${THEME_ATTRIBUTE_NAME}="${themeValue}"]`;
