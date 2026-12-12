export const sidebarPanelNames = [
  "assets",
  "components",
  "navigator",
  "pages",
  "marketplace",
  "styleManager",
] as const;

export type SidebarPanelName = (typeof sidebarPanelNames)[number] | "none";
