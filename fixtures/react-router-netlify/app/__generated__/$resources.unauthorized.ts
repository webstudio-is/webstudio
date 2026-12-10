import type { ReactNode } from "react";
import type { System } from "@webstudio-is/sdk";
export const UnauthorizedPage:
  | undefined
  | ((props: { system: System }) => ReactNode) = undefined;
