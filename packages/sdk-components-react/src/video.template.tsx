/** @jsxImportSource @webstudio-is/template */
import type { TemplateMeta } from "@webstudio-is/template";
import { Video } from "./components";

export const meta: TemplateMeta = {
  category: "media",
  order: 0.5,
  description: "Play an uploaded or hosted video.",
  template: <Video controls playsInline preload="metadata" />,
};
