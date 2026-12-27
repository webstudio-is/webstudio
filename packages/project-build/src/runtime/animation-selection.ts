import { getAncestorReferenceMeta } from "@webstudio-is/sdk-components-registry/metas";
import { findProp } from "./prop-utils";
import {
  getParentInstanceById,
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
}: {
  action: Extract<Prop, { type: "animationAction" }>;
  instances: Instances;
  props: Props;
  nextProps: Prop[];
  rename?: AnimationRename;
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
  const links = new Map<string, string>();
  for (const prop of props.values()) {
    if (
      prop.name === "group" &&
      prop.type === "string" &&
      (prop.value === groupId || prop.value === "nearest")
    ) {
      links.set(prop.instanceId, prop.value);
    }
  }
  let parents: ReturnType<typeof getParentInstanceById> | undefined;
  for (const prop of props.values()) {
    if (prop.type !== "string" || prop.name !== "animation") {
      continue;
    }
    const playerId = prop.instanceId;
    const link = links.get(playerId);
    const selected = prop.value.trim();
    if (
      !link ||
      (selected && after.includes(selected)) ||
      nextProps.some(
        (next) =>
          next.instanceId === playerId &&
          (next.name === "animation" ||
            (next.name === "group" && next.value !== link))
      )
    ) {
      continue;
    }
    const reference = getAncestorReferenceMeta(
      instances.get(playerId)?.component,
      "group"
    );
    if (reference?.selectionProp !== "animation") {
      continue;
    }
    parents ??= getParentInstanceById(instances);
    const target = findMatchingAncestor(playerId, parents, (id) =>
      link === "nearest"
        ? instances.get(id)?.component === reference.component
        : id === link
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
    if (link.name !== "group" || link.type !== "string") {
      continue;
    }
    const { instanceId } = link;
    const reference = getAncestorReferenceMeta(
      instances.get(instanceId)?.component,
      "group"
    );
    if (
      reference?.selectionProp !== "animation" ||
      findProp(nextProps, instanceId, "animation")
    ) {
      continue;
    }
    const previous = findProp(props.values(), instanceId, "animation");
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
      name: "animation",
      value,
    });
  }
};
