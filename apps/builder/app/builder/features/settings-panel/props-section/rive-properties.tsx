import { OffsetInput } from "~/builder/features/style-panel/shared/keyframes/animation-keyframes";
import { NumberControl } from "../controls/number";
import { PropertyLabelContext } from "../property-label";
import { PlayerControl } from "./animation/player-control";
import type { ObjectLeafProps } from "./object-control";

export const renderRiveProperty = ({
  context,
  prefix,
  path,
  meta,
  field,
}: ObjectLeafProps) => {
  const { design, instanceId, computed, saved, onChange, remove, options } =
    context;
  const name = path.join("/");
  const range = meta.type === "number" || meta.control === "color";
  const group = computed.get(prefix + "group");
  const animated = Boolean(group) && group !== "none";
  const player = (key: string, label: string) => (
    <PropertyLabelContext.Provider value={label}>
      <PlayerControl
        component="Rive"
        name={key}
        prefix={prefix}
        instanceId={instanceId}
        values={computed}
      />
    </PropertyLabelContext.Provider>
  );
  const start = prefix + "start";
  const offset = computed.get(start);
  return (
    <>
      {design && player("group", "Group")}
      {design && animated && player("animation", "Animation")}
      {animated && range && field("start", "Start")}
      {animated && !range && (design || saved.has(start)) && (
        <PropertyLabelContext.Provider value="Start">
          <NumberControl
            instanceId={instanceId}
            propName={start}
            prop={saved.get(start)}
            computedValue={offset}
            onChange={(value) => onChange(start, value)}
            meta={{
              type: "number",
              control: "number",
              required: false,
              label: "Start",
            }}
            renderInput={(id, readOnly) => (
              <OffsetInput
                id={id}
                label="Start"
                disabled={readOnly}
                placeholder={0}
                value={typeof offset === "number" ? offset : undefined}
                onChange={(value) =>
                  value === undefined
                    ? remove([start])
                    : onChange(start, { type: "number", value })
                }
              />
            )}
          />
        </PropertyLabelContext.Provider>
      )}
      {animated && range && field("end", "End")}
      {(!animated ||
        (!range && !options?.riveTrigger?.options.includes(name))) &&
        field("value", "Value")}
      {animated &&
        options?.riveArtboard?.options.includes(name) &&
        field("end", "End")}
    </>
  );
};
