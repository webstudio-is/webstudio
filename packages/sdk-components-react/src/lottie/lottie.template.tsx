/** @jsxImportSource @webstudio-is/template */
import type { TemplateMeta } from "@webstudio-is/template";
import { Lottie } from "../components";

export const meta: TemplateMeta = {
  label: "Lottie",
  category: "media",
  description: "Play a Lottie animation from a JSON or .lottie file.",
  template: <Lottie player="Auto" stateMachine="Auto" />,
};
