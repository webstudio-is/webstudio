import { playerPropertyFields } from "../player-meta";

const fields = ["path", "object", ...playerPropertyFields, "value"] as const;

export const rivePropertyRow = {
  namespace: "modelProperties",
  fields,
} as const;

export const riveInputRow = {
  namespace: "stateMachineInputs",
  fields,
} as const;
