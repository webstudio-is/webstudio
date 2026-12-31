import { transpileExpression } from "@webstudio-is/expression";
import {
  animationVariableId,
  encodeDataVariableId,
  type Instances,
  type Props,
  type Prop,
  type Instance,
} from "@webstudio-is/sdk";
import { throwBuilderRuntimeError } from "./errors";
import type { AnimationRename } from "./style-utils";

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
  if (!rename) {
    return;
  }
  const previous = props.get(action.id);
  const before =
    previous?.type === "animationAction"
      ? previous.value.animations.map((entry) => entry.name?.trim())
      : [];
  const after = action.value.animations.map((entry) => entry.name?.trim());
  if (
    before.filter((name) => name === rename.oldName).length !== 1 ||
    after.filter((name) => name === rename.newName).length !== 1 ||
    before.includes(rename.newName) ||
    after.includes(rename.oldName)
  ) {
    return throwBuilderRuntimeError(
      "INVALID_INPUT",
      "Rename one existing animation to a new name in this group."
    );
  }
  const variable = encodeDataVariableId(animationVariableId(action.instanceId));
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
  // Match updateProps by instance and name, including new bindings and
  // replacements of literal values. The last update owns the final value.
  const key = (prop: Prop) => JSON.stringify([prop.instanceId, prop.name]);
  const consumers = new Map<string, { source: Prop; index?: number }>();
  for (const source of props.values()) {
    consumers.set(key(source), { source });
  }
  for (const [index, source] of nextProps.entries()) {
    consumers.set(key(source), { source, index });
  }
  for (const { source, index } of consumers.values()) {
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
    if (updated && index !== undefined) {
      nextProps[index] = updated;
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
};
