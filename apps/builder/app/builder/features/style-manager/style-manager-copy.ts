import type { CssVariableType } from "@webstudio-is/sdk";

/**
 * Approved baseline copy for the Style Manager UI.
 * Kept concise and aligned with existing Webstudio Builder sentence-case style.
 */
export const STYLE_MANAGER_COPY = {
  panelTitle: "Style manager",
  tabs: {
    tokens: "Tokens",
    cssVariables: "CSS variables",
    themes: "Themes",
  },
  searchPlaceholder: "Search...",
  create: {
    token: "New token",
    cssVariable: "New CSS variable",
    group: "New group",
    theme: "New theme",
  },
  empty: {
    tokens: "No tokens yet.",
    cssVariables: "No CSS variables yet.",
    groups: "No groups yet.",
    themes: "No themes yet.",
  },
  groups: {
    label: "Groups",
    allTokens: "All tokens",
    ungrouped: "Ungrouped",
    renameTitle: "Rename group",
    deleteTitle: "Delete group",
  },
  typeSelector: {
    label: "Type",
    none: "None",
    suggested: (typeLabel: string) => `Suggested: ${typeLabel}`,
  },
  themes: {
    createTitle: "New theme",
    createConfirm: "Create",
    rename: "Rename",
    renameTitle: "Rename theme",
    delete: "Delete",
    siteTheme: "Site theme",
    siteThemeNone: "None",
    pickerLabel: "Theme",
    elementThemeInherit: "Inherit",
    elementThemeInheritFrom: (themeName: string) => `Inherit (${themeName})`,
    tokensLabel: "Tokens",
    assignTokens: "Assign tokens",
    deleteDialog: {
      title: "Delete theme",
      body: (themeName: string) => `Delete "${themeName}"?`,
      keepTokens: "Keep tokens",
      deleteTokens: "Delete theme and its tokens",
      sharedHeading: "Shared tokens",
      sharedWarning:
        "Deleting these tokens also removes them from other themes and elements that use them.",
      cancel: "Cancel",
      confirm: "Delete",
    },
  },
  validation: {
    groupRequired: "Group name cannot be empty",
    groupDuplicate: "A group with this name already exists",
    themeRequired: "Theme name cannot be empty",
    themeDuplicate: "A theme with this name already exists",
    themeInvalid: "Theme name must be a valid data-theme value",
  },
  actions: {
    create: "Create",
    rename: "Rename",
    delete: "Delete",
    cancel: "Cancel",
    close: "Close",
    save: "Save",
    lock: "Lock",
    unlock: "Unlock",
    clearStyles: "Clear styles",
    import: "Import",
    moreActions: "More actions",
    copy: "Copy",
    download: "Download",
  },
  sidebar: {
    sectionsToggle: "Sections",
  },
  dtcg: {
    importTitle: "Import DTCG",
    exportTitle: "Export DTCG",
    chooseFiles: "Choose JSON files",
    setsLabel: "Sets",
    modifierLabel: "Theme modifier",
    contextsLabel: "Theme contexts",
    otherModifiersLabel: "Fixed contexts",
    exportScopeLabel: "Scope",
    exportScopes: {
      project: "Project",
      groups: "Groups",
      themes: "Themes",
    },
    setDefaultTheme: "Set default context as site theme",
  },
} as const;

export const CSS_VARIABLE_TYPE_LABELS: Readonly<
  Record<CssVariableType, string>
> = {
  color: "Color",
  dimension: "Dimension",
  fontFamily: "Font family",
  fontWeight: "Font weight",
  duration: "Duration",
  cubicBezier: "Cubic bezier",
  number: "Number",
  strokeStyle: "Stroke style",
  border: "Border",
  transition: "Transition",
  shadow: "Shadow",
  gradient: "Gradient",
  typography: "Typography",
};
