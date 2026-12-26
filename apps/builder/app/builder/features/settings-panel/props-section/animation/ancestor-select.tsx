import { Select } from "@webstudio-is/design-system";
import {
  $hoveredInstanceSelector,
  $registeredComponentMetas,
} from "~/shared/nano-states";
import { $instances } from "~/shared/sync/data-stores";
import { getInstanceLabel } from "~/builder/shared/instance-label";

export const getAncestors = (selected: string[]) => {
  const instances = $instances.get();
  const metas = $registeredComponentMetas.get();
  return selected.slice(1).flatMap((instanceId, index) => {
    const instance = instances.get(instanceId);
    if (!instance || !metas.has(instance.component)) {
      return [];
    }
    return [
      {
        instanceId,
        selector: selected.slice(index + 1),
        label: getInstanceLabel(instance),
        component: instance.component,
      },
    ];
  });
};

export const AncestorSelect = ({
  options,
  value,
  onChange,
  onItemHighlight,
}: {
  options: { value: string; label: string; selector?: string[] }[];
  value: string;
  onChange: (value: string) => void;
  onItemHighlight?: (value?: string) => void;
}) => (
  <Select
    options={options.map((option) => option.value)}
    value={value}
    getLabel={(value) =>
      options.find((option) => option.value === value)?.label ?? "-"
    }
    onItemHighlight={(value) => {
      $hoveredInstanceSelector.set(
        options.find((option) => option.value === value)?.selector
      );
      onItemHighlight?.(value);
    }}
    onChange={onChange}
  />
);
