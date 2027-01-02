import { PageSettingsHead } from "./page-settings-head";

export const PageSettingsTitle = ({ children }: { children: string }) => (
  <PageSettingsHead tag="title">{children}</PageSettingsHead>
);
