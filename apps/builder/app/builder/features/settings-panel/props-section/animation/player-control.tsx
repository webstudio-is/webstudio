import { getAnimationEntryIndex } from "@webstudio-is/sdk/runtime";
import { produce } from "immer";
import {
  getAnimationSelectionName,
  type BuilderRuntimeOperationInput,
} from "@webstudio-is/project-build/runtime";
import { useStore } from "@nanostores/react";
import type { Prop } from "@webstudio-is/sdk";
import { Select } from "@webstudio-is/design-system";
import { $propsIndex, $selectedInstanceSelector } from "~/shared/nano-states";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { PropertyLabel } from "../../property-label";
import { ResponsiveLayout } from "../../shared";
import { AncestorSelect, getAncestors } from "./ancestor-select";

export const PlayerControl = ({
  component,
  name,
  instanceId,
  values,
  prefix = "",
  onGroupChange,
  children,
}: {
  component: string;
  name: string;
  instanceId: string;
  values: Map<string, unknown>;
  prefix?: string;
  onGroupChange?: (value: string) => void;
  children?: React.ReactNode;
}) => {
  const selector = useStore($selectedInstanceSelector);
  const { propsByInstanceId } = useStore($propsIndex);
  const ancestors = getAncestors(selector ?? []);
  if (
    component === "Video" &&
    ancestors[0]?.component ===
      "@webstudio-is/sdk-components-animation:VideoAnimation"
  ) {
    return null;
  }
  const slot = ancestors.findIndex(({ component }) => component === "Slot");
  const groups = ancestors
    .slice(0, slot < 0 ? undefined : slot)
    .filter(
      ({ component }) =>
        component === "@webstudio-is/sdk-components-animation:AnimateChildren"
    );
  const groupName = prefix + "group";
  const animationName = prefix + "animation";
  const selection = values.get(groupName);
  const findGroup = (value: unknown) =>
    value === "nearest"
      ? groups[0]
      : groups.find((group) => group.instanceId === value);
  const getAction = (value: unknown) => {
    const group = findGroup(value);
    return (
      group &&
      propsByInstanceId
        .get(group.instanceId)
        ?.find(
          (prop): prop is Extract<Prop, { type: "animationAction" }> =>
            prop.type === "animationAction"
        )
    );
  };
  const connect = (value: string, index?: number) => {
    if (value === "none") {
      executeRuntimeMutation({
        id: "instances.deleteProps",
        input: { deletions: [{ instanceId, name: groupName }] },
      });
      return;
    }
    const updates: BuilderRuntimeOperationInput<"instances.updateProps">["updates"] =
      [];
    if (index === undefined) {
      updates.push({ instanceId, name: groupName, type: "string", value });
    } else {
      const action = getAction(value);
      const entry = action?.value.animations[index];
      if (!action || !entry) {
        return;
      }
      const name = getAnimationSelectionName(action.value.animations, index);
      if (name !== entry.name?.trim()) {
        updates.push({
          instanceId: action.instanceId,
          name: action.name,
          type: "animationAction",
          value: produce(action.value, (draft) => {
            draft.animations[index].name = name;
          }),
        });
      }
      updates.push({
        instanceId,
        name: animationName,
        type: "string",
        value: name,
      });
    }
    executeRuntimeMutation({ id: "instances.updateProps", input: { updates } });
  };
  if (name === "group") {
    return (
      <ResponsiveLayout label={<PropertyLabel name={prefix + name} />}>
        <AncestorSelect
          options={[
            { value: "none", label: "None" },
            {
              value: "nearest",
              label: "Nearest",
              selector: groups[0]?.selector,
            },
            ...groups.map(({ instanceId, selector, label }) => ({
              value: instanceId,
              selector,
              label,
            })),
          ]}
          value={
            selection === "nearest"
              ? "nearest"
              : (findGroup(selection)?.instanceId ?? "none")
          }
          onChange={onGroupChange ?? connect}
        />
      </ResponsiveLayout>
    );
  }
  const entries = getAction(selection)?.value.animations;
  if (component === "Shader" && name !== "animation" && name !== "timeline") {
    const scrubbing = Boolean(values.get("timeline") && entries?.length);
    return scrubbing === !["speed", "frame"].includes(name) ? children : null;
  }
  if (typeof selection !== "string" || !findGroup(selection)) {
    return null;
  }
  if (name === "timeline") {
    return children;
  }
  if (!entries?.length) {
    return null;
  }
  const index = getAnimationEntryIndex(entries, values.get(animationName));
  return (
    <ResponsiveLayout label={<PropertyLabel name={prefix + name} />}>
      <Select
        fullWidth
        options={entries.map((_, i) => String(i))}
        value={String(index)}
        getLabel={(value) => {
          const position = Number(value);
          const label = entries[position]?.name?.trim();
          if (!label) {
            return String(position + 1);
          }
          return entries.some(
            (entry, i) => i !== position && entry.name?.trim() === label
          )
            ? `${label} (${position + 1})`
            : label;
        }}
        onChange={(value) => connect(selection, Number(value))}
      />
    </ResponsiveLayout>
  );
};
