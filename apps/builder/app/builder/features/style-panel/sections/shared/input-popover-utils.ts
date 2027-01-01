import type { CssProperty } from "@webstudio-is/css-engine";
import type { Modifiers } from "../../shared/modifier-keys";

const allSides: CssProperty[][] = [
  ["padding-top", "padding-right", "padding-bottom", "padding-left"],
  ["margin-top", "margin-right", "margin-bottom", "margin-left"],
  ["top", "right", "bottom", "left"],
];

const oppositeSides: CssProperty[][] = [
  ["padding-top", "padding-bottom"],
  ["padding-right", "padding-left"],
  ["margin-top", "margin-bottom"],
  ["margin-right", "margin-left"],
  ["top", "bottom"],
  ["left", "right"],
];

export const getModifierProperties = (
  property: CssProperty,
  { shiftKey, altKey }: Pick<Modifiers, "shiftKey" | "altKey">
) => {
  const groups = shiftKey ? allSides : altKey ? oppositeSides : [];
  return groups.find((group) => group.includes(property)) ?? [property];
};

// Arrow modifiers adjust the step, not the selection made when opening the input.
export const getCommitProperties = (
  property: CssProperty,
  activeProperties: CssProperty[],
  event: Pick<Modifiers, "shiftKey" | "altKey"> & { type: string }
) =>
  event.type === "delta"
    ? activeProperties
    : getModifierProperties(property, event);
