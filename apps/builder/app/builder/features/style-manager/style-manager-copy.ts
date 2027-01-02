import type { CssVariableType } from "@webstudio-is/sdk";

export const STYLE_MANAGER_COPY = {
  groupAlreadyExists: "group already exists",
  panelTitle: "Style manager",
  searchPlaceholder: "Search...",
  searchAll: "All",
  searchCustom: (count: number) => `Custom (${count})`,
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
    group: "New group",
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
    moveUp: "Move up",
    moveDown: "Move down",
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
    contextLabel: "Context",
    exportScopeLabel: "Scope",
    exportFormatLabel: "Format",
    exportScopes: {
      project: "Project",
      collections: "Collections",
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
  },
} as const;

export const STYLE_MANAGER_SEARCH_SCOPES = {
  tokens: STYLE_MANAGER_COPY.sections.allTokens,
  localStyles: STYLE_MANAGER_COPY.sections.localStyles,
  properties: STYLE_MANAGER_COPY.sections.properties,
  variables: STYLE_MANAGER_COPY.sections.variables,
  values: "Values",
} as const;

export type StyleManagerSearchScope = keyof typeof STYLE_MANAGER_SEARCH_SCOPES;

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
