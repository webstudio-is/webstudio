import { Select } from "@webstudio-is/design-system";
import { getInstancePath } from "@webstudio-is/project-build/runtime";
import {
  $hoveredInstanceSelector,
  $registeredComponentMetas,
} from "~/shared/nano-states";
import { $instances } from "~/shared/sync/data-stores";
import { getInstanceLabel } from "~/builder/shared/instance-label";

export const getAncestors = (selected: string[]) => {
  const instances = $instances.get();
  const metas = $registeredComponentMetas.get();
  return (getInstancePath(selected.slice(1), instances) ?? [])
    .filter(({ instance }) => metas.has(instance.component))
    .map(({ instance, instanceSelector }) => ({
      instanceId: instance.id,
      selector: instanceSelector,
      label: getInstanceLabel(instance),
      component: instance.component,
    }));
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
    css={{ maxWidth: "100%" }}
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
