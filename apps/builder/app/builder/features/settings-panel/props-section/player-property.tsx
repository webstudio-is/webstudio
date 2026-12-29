import type { ReactNode } from "react";
import { PropertyLabelContext } from "../property-label";
import { PlayerControl } from "./animation/player-control";
import type { ObjectLeafProps } from "./object-control";

export const renderPlayerProperty = (
  component: string,
  { context, prefix, field, meta, initialize }: ObjectLeafProps,
  renderDiscrete?: () => ReactNode
) => {
  const { design, computed, instanceId } = context;
  const range = meta.type === "number" || meta.control === "color";
  if (!range && !renderDiscrete) {
    return field("value", "Value");
  }
  const group = computed.get(prefix + "group");
  const animated = Boolean(group) && group !== "none";
  const player = (key: string, label: string) => (
    <PropertyLabelContext.Provider value={label}>
      <PlayerControl
        component={component}
        name={key}
        prefix={prefix}
        onGroupChange={
          initialize && !animated
            ? (value) => initialize("group", { type: "string", value })
            : undefined
        }
        instanceId={instanceId}
        values={computed}
      />
    </PropertyLabelContext.Provider>
  );
  return (
    <>
      {design && player("group", "Group")}
      {design && animated && player("animation", "Animation")}
      {!animated && field("value", "Value")}
      {animated && range && field("start", "Start")}
      {animated && range && field("end", "End")}
      {animated && !range && renderDiscrete?.()}
    </>
  );
};
