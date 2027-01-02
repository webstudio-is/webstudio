import type { CssVariableType } from "@webstudio-is/sdk";

export const STYLE_MANAGER_COPY = {
  groupAlreadyExists: "group already exists",
  panelTitle: "Style manager",
  searchPlaceholder: "Search...",
  sections: {
    collections: "Collections",
    allTokens: "Tokens",
    globalRoot: "Global root",
    localStyles: "Local styles",
    variables: "Variables",
    properties: "Properties",
  },
  create: {
    token: "New token",
    collection: "New collection",
    cssVariable: "New CSS variable",
    group: "New group",
    mode: "New mode",
  },
  add: {
    variable: "Add variable",
    property: "Add property",
    group: "Add group",
  },
  modes: {
    label: "Modes",
    manage: "Manage modes",
    namePlaceholder: "Name",
    valuePlaceholder: "Value",
    siteDefault: "Site default",
    elementScope: "Element mode",
    inherit: "Inherit",
    deleteTitle: "Delete mode",
    deleteBody: (label: string) =>
      `Are you sure you want to delete "${label}"?`,
    deleteImpact: (singleCount: number, combinedCount: number) =>
      `${
        singleCount + combinedCount
      } conditional declarations (${singleCount} single, ${combinedCount} combined) will be removed. Tokens will be kept.`,
    moveUp: "Move up",
    moveDown: "Move down",
  },
  bulk: {
    selectAll: "Select all",
    selectedCount: (count: number) => `${count} selected`,
    group: "Group",
    move: "Move",
    ungroup: "Ungroup",
    addToCollection: "Collections",
  },
  typeSelector: {
    label: "Type",
    none: "None",
    suggested: (typeLabel: string) => `Suggested: ${typeLabel}`,
  },
  state: {
    label: "State",
    none: "Default",
  },
  actions: {
    create: "Create",
    rename: "Rename",
    duplicate: "Duplicate",
    delete: "Delete",
    cancel: "Cancel",
    close: "Close",
    lock: "Lock",
    unlock: "Unlock",
    clearStyles: "Clear styles",
    settings: "Settings",
    showInstance: "Show instance",
    reset: "Reset value",
    import: "Import",
    export: "Export",
    moreActions: "More actions",
    copy: "Copy",
    download: "Download",
  },
  dtcg: {
    importTitle: "Import DTCG",
    exportTitle: "Export DTCG",
    chooseFiles: "Choose JSON files",
    setsLabel: "Sets",
    importAsModes: "Import modifiers as modes",
    contextLabel: "Context",
    exportScopeLabel: "Scope",
    exportFormatLabel: "Format",
    exportScopes: {
      project: "Project",
      collections: "Collections",
      modes: "Modes",
    },
    exportFormats: {
      auto: "Auto",
      format: "Format",
      resolver: "Resolver",
    },
  },
  empty: {
    noResults: "No results",
    tokens: "No tokens yet.",
    variables: "No CSS variables yet.",
    properties: "No properties yet.",
    modes: "No modes yet.",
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
