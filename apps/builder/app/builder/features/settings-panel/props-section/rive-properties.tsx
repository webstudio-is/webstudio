import { OffsetInput } from "~/builder/features/style-panel/shared/keyframes/animation-keyframes";
import { NumberControl } from "../controls/number";
import { PropertyLabelContext } from "../property-label";
import { renderPlayerProperty } from "./player-property";
import type { ObjectLeafProps } from "./object-control";

export const renderRiveProperty = (props: ObjectLeafProps) => {
  const { context, prefix, path, field } = props;
  const { design, instanceId, computed, saved, onChange, remove, options } =
    context;
  const inputs = context.namespace === "stateMachineInputs";
  const name = inputs ? path[0] : path.join("/");
  const triggers = inputs ? options?.stateMachineTrigger : options?.riveTrigger;
  const start = prefix + "start";
  const offset = computed.get(start);
  return renderPlayerProperty("Rive", props, () => (
    <>
      {(design || saved.has(start)) && (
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
      {!triggers?.options.includes(name) && field("value", "Value")}
      {!inputs &&
        options?.riveArtboard?.options.includes(name) &&
        field("end", "End")}
    </>
  ));
};
