import {
  getParentInstanceById,
  type Instances,
  type Prop,
} from "@webstudio-is/sdk";
import { componentMetas } from "@webstudio-is/sdk-components-registry/metas";
import { throwBuilderRuntimeError } from "./errors";

export const getAncestorReference = (prop: Prop, instances: Instances) => {
  if (prop.type !== "string") {
    return;
  }
  const component = instances.get(prop.instanceId)?.component;
  const meta = component
    ? componentMetas.get(component)?.props?.[prop.name]
    : undefined;
  if (meta?.control === "select" && !meta.options.includes(prop.value)) {
    return meta.ancestorReference;
  }
};

// The parent index stops at Slots, where one child can have several placements.
export const findMatchingAncestor = (
  instanceId: string,
  parents: ReadonlyMap<string, string>,
  matches: (id: string) => boolean
) => {
  let id = parents.get(instanceId);
  for (let depth = 0; id !== undefined && depth < parents.size; depth += 1) {
    if (matches(id)) {
      return id;
    }
    id = parents.get(id);
  }
};

export const assertAncestorReferences = (
  instances: Instances,
  props: Iterable<Prop>
) => {
  let parents: ReturnType<typeof getParentInstanceById> | undefined;
  for (const prop of props) {
    if (prop.type !== "string") {
      continue;
    }
    const reference = getAncestorReference(prop, instances);
    if (!reference) {
      continue;
    }
    parents ??= getParentInstanceById(instances);
    if (
      instances.get(prop.value)?.component !== reference.component ||
      !findMatchingAncestor(prop.instanceId, parents, (id) => id === prop.value)
    ) {
      return throwBuilderRuntimeError("INVALID_INPUT", reference.error);
    }
  }
};
