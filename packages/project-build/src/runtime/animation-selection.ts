import { transpileExpression } from "@webstudio-is/expression";
import { getAncestorReferenceMeta } from "@webstudio-is/sdk-components-registry/metas";
import { findProp } from "./prop-utils";
import {
  getParentInstanceById,
  animationVariableId,
  encodeDataVariableId,
  type Instance,
  type Instances,
  type Props,
  type Prop,
} from "@webstudio-is/sdk";
import { findMatchingAncestor } from "./ancestor-reference";
import { throwBuilderRuntimeError } from "./errors";
import { getAnimationSelectionName, type AnimationRename } from "./style-utils";

// A full list replacement does not identify a rename. As with global keyframes,
// only an explicit old/new pair rewrites references to the new name.
export const updateAnimationConsumers = ({
  action,
  instances,
  props,
  nextProps,
  rename,
  changedInstances,
}: {
  action: Extract<Prop, { type: "animationAction" }>;
  instances: Instances;
  props: Props;
  nextProps: Prop[];
  rename?: AnimationRename;
  changedInstances: Instances;
}) => {
  const entries = action.value.animations;
  const previous = props.get(action.id);
  const old =
    previous?.type === "animationAction" ? previous.value.animations : [];
  const before = old.map((entry) => entry.name?.trim());
  const after = entries.map((entry) => entry.name?.trim());
  if (
    rename &&
    (before.filter((name) => name === rename.oldName).length !== 1 ||
      after.filter((name) => name === rename.newName).length !== 1 ||
      before.includes(rename.newName) ||
      after.includes(rename.oldName))
  ) {
    return throwBuilderRuntimeError(
      "INVALID_INPUT",
      "Rename one existing animation to a new name in this group."
    );
  }
  if (
    !rename &&
    before.length === after.length &&
    before.every((name, index) => name === after[index])
  ) {
    return;
  }
  const groupId = action.instanceId;
  if (rename) {
    const variable = encodeDataVariableId(animationVariableId(groupId));
    const rewrite = (expression: string) => {
      if (!expression.includes(variable)) {
        return expression;
      }
      try {
        return transpileExpression({
          expression,
          replaceMember: (identifier, key) =>
            identifier === variable && key === rename.oldName
              ? rename.newName
              : undefined,
        });
      } catch {
        // Preserve unrelated malformed legacy bindings.
        return expression;
      }
    };
    for (const prop of props.values()) {
      if (prop.type !== "expression" && prop.type !== "action") {
        continue;
      }
      const pending = findProp(nextProps, prop.instanceId, prop.name);
      const source = pending ?? prop;
      let updated: Prop | undefined;
      if (source.type === "expression") {
        const value = rewrite(source.value);
        if (source.value !== value) {
          updated = { ...source, value };
        }
      }
      if (source.type === "action") {
        const value = source.value.map((step) => {
          const code = rewrite(step.code);
          return step.code === code ? step : { ...step, code };
        });
        if (value.some((step, index) => step !== source.value[index])) {
          updated = { ...source, value };
        }
      }
      if (updated && pending) {
        nextProps[nextProps.indexOf(pending)] = updated;
      } else if (updated) {
        nextProps.push(updated);
      }
    }
    for (const [id, original] of instances) {
      const current = changedInstances.get(id) ?? original;
      let updated: Instance | undefined;
      for (const [index, child] of current.children.entries()) {
        if (child.type === "expression") {
          const value = rewrite(child.value);
          if (value !== child.value) {
            updated ??= { ...current, children: [...current.children] };
            updated.children[index] = { ...child, value };
            changedInstances.set(id, updated);
          }
        }
      }
    }
  }
  const links = new Map<
    string,
    Map<string, { name: string; value: string; component: string }>
  >();
  for (const prop of props.values()) {
    if (
      prop.type !== "string" ||
      (prop.value !== groupId && prop.value !== "nearest")
    ) {
      continue;
    }
    const reference = getAncestorReferenceMeta(
      instances.get(prop.instanceId)?.component,
      prop.name
    );
    if (!reference) {
      continue;
    }
    const selections = links.get(prop.instanceId) ?? new Map();
    selections.set(reference.selectionProp, {
      name: prop.name,
      value: prop.value,
      component: reference.component,
    });
    links.set(prop.instanceId, selections);
  }
  let parents: ReturnType<typeof getParentInstanceById> | undefined;
  for (const prop of props.values()) {
    if (prop.type !== "string") {
      continue;
    }
    const playerId = prop.instanceId;
    const link = links.get(playerId)?.get(prop.name);
    if (!link) {
      continue;
    }
    const selected = prop.value.trim();
    if (
      (selected && after.includes(selected)) ||
      nextProps.some(
        (next) =>
          next.instanceId === playerId &&
          (next.name === prop.name ||
            (next.name === link.name && next.value !== link.value))
      )
    ) {
      continue;
    }
    parents ??= getParentInstanceById(instances);
    const target = findMatchingAncestor(playerId, parents, (id) =>
      link.value === "nearest"
        ? instances.get(id)?.component === link.component
        : id === link.value
    );
    if (target !== groupId) {
      continue;
    }
    let value = "";
    if (rename && selected === rename.oldName) {
      value = rename.newName;
    } else if (entries.length) {
      const first = entries[0];
      value = getAnimationSelectionName(entries, 0);
      if (value !== first.name?.trim()) {
        first.name = value;
      }
    }
    if (value !== prop.value) {
      nextProps.push({ ...prop, value });
    }
  }
};

export const applyAnimationDefaults = ({
  instances,
  props,
  nextProps,
  createId,
}: {
  instances: Instances;
  props: Props;
  nextProps: Prop[];
  createId: () => string;
}) => {
  // Group-only updates in both the Builder and MCP select the first entry.
  // Process the complete batch so explicit choices and renames take priority.
  let parents: ReturnType<typeof getParentInstanceById> | undefined;
  for (const link of nextProps) {
    if (link.type !== "string") {
      continue;
    }
    const { instanceId } = link;
    const reference = getAncestorReferenceMeta(
      instances.get(instanceId)?.component,
      link.name
    );
    if (
      !reference ||
      findProp(nextProps, instanceId, reference.selectionProp)
    ) {
      continue;
    }
    const previous = findProp(
      props.values(),
      instanceId,
      reference.selectionProp
    );
    if (previous && props.get(link.id)?.value === link.value) {
      continue;
    }
    let group = link.value;
    if (group === "nearest") {
      parents ??= getParentInstanceById(instances);
      group =
        findMatchingAncestor(
          instanceId,
          parents,
          (id) => instances.get(id)?.component === reference.component
        ) ?? "";
    }
    const pending = findProp(nextProps, group, "action");
    const action = pending ?? findProp(props.values(), group, "action");
    let value = "";
    if (
      group !== "none" &&
      action?.type === "animationAction" &&
      action.value.animations.length
    ) {
      const entries = action.value.animations;
      value = getAnimationSelectionName(entries, 0);
      if (value !== entries[0].name?.trim()) {
        // An inserted fragment can contain frozen props from the JSX parser.
        const named = structuredClone(action);
        named.value.animations[0].name = value;
        const index = pending ? nextProps.indexOf(pending) : nextProps.length;
        nextProps[index] = named;
      }
    }
    nextProps.push({
      instanceId,
      id: previous?.id ?? createId(),
      type: "string",
      name: reference.selectionProp,
      value,
    });
  }
};
