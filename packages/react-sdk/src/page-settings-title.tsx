import { markPageSetting, PageSettingsHead } from "./page-settings-head";

export const PageSettingsTitle = ({ children }: { children: string }) => (
  <PageSettingsHead selector="title">
    <title ref={markPageSetting}>{children}</title>
  </PageSettingsHead>
);
