import { playerPropertyFields } from "../player-meta";

export const rivePropertyRow = {
  namespace: "modelProperties",
  aliases: ["rive"],
  fields: ["path", "name", "object", ...playerPropertyFields, "value"],
} as const;

export const riveInputRow = {
  namespace: "stateMachineInputs",
  fields: ["path", "object", ...playerPropertyFields, "value"],
} as const;
