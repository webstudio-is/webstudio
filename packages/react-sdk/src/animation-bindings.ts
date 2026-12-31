import { getExpressionIdentifiers } from "@webstudio-is/expression";
import {
  type Instances,
  type Props,
  type Scope,
  getAnimationParameter,
  getParentInstanceById,
  encodeDataVariableId,
  blockComponent,
  blockBodyComponent,
  collectionComponent,
} from "@webstudio-is/sdk";
import { showAttribute, textContentAttribute } from "./props";
import type { ComponentGenerationPolicy } from "./component-generator";

export type AnimationBinding = {
  target: boolean;
  groups: string[];
  names: Set<string>;
};

// Locate the rendered child below each group. Collections and content blocks
// don't render an element. Their individual children own the animated refs.
export const getAnimationBindings = (instances: Instances, props: Props) => {
  const bindings = new Map<string, AnimationBinding>();
  const groups = new Map<string, string>();
  for (const instance of instances.values()) {
    const parameter = getAnimationParameter(instance);
    if (parameter) {
      groups.set(encodeDataVariableId(parameter.id), instance.id);
    }
  }
  if (!groups.size) {
    return bindings;
  }
  const groupIds = new Set(groups.values());
  const parents = getParentInstanceById(instances);
  const binding = (id: string) => {
    let value = bindings.get(id);
    if (!value) {
      value = { target: false, groups: [], names: new Set() };
      bindings.set(id, value);
    }
    return value;
  };
  const collect = (id: string, name: string, expression: string) => {
    for (const identifier of getExpressionIdentifiers(expression)) {
      const group = groups.get(identifier);
      if (!group) {
        continue;
      }
      let target: string | undefined;
      let current = instances.get(id);
      const seen = new Set<string>();
      while (current && current.id !== group && !seen.has(current.id)) {
        seen.add(current.id);
        if (
          !groupIds.has(current.id) &&
          ![collectionComponent, blockComponent, blockBodyComponent].includes(
            current.component
          )
        ) {
          target = current.id;
        }
        current = instances.get(parents.get(current.id) ?? "");
      }
      if (current?.id !== group || !target) {
        continue;
      }
      binding(target).target = true;
      const consumer = binding(id);
      if (!consumer.groups.includes(group)) {
        consumer.groups.push(group);
      }
      consumer.names.add(name);
    }
  };
  for (const prop of props.values()) {
    if (prop.type === "expression") {
      collect(prop.instanceId, prop.name, prop.value);
    }
    if (prop.type === "action") {
      for (const step of prop.value) {
        collect(prop.instanceId, prop.name, step.code);
      }
    }
  }
  for (const instance of instances.values()) {
    for (const child of instance.children) {
      if (child.type === "expression") {
        collect(instance.id, textContentAttribute, child.value);
      }
    }
  }
  return bindings;
};

export const createAnimationBindingPolicy = ({
  instances,
  props,
  scope,
}: {
  instances: Instances;
  props: Props;
  scope: Scope;
}): ComponentGenerationPolicy | undefined => {
  const bindings = getAnimationBindings(instances, props);
  if (!bindings.size) {
    return;
  }
  const declarations = new Map<string, string>();
  return {
    declarations,
    // A new action object restarts a nested group's effects on every sample.
    hoistProp(prop, value) {
      if (prop.type !== "animationAction") {
        return;
      }
      const name = scope.getName(
        `animationAction:${prop.id}`,
        "animationAction"
      );
      declarations.set(
        name,
        `const ${name}: import("@webstudio-is/sdk").AnimationAction = ${value}\n`
      );
      return name;
    },
    // Limit virtual sources to this instance's own expressions. A stale
    // reference inside a Slot must not capture a surrounding render argument.
    instanceSources(instance, dataSources) {
      const groups = bindings.get(instance.id)?.groups;
      if (!groups?.length) {
        return;
      }
      const sources = new Map(dataSources);
      for (const id of groups) {
        const parameter = getAnimationParameter(instances.get(id))!;
        sources.set(parameter.id, parameter);
      }
      return sources;
    },
    wrapElement(instance, element, helpers) {
      const binding = bindings.get(instance.id);
      if (!binding) {
        return element;
      }
      helpers?.add("AnimationBindings");
      const names = binding.groups.map((id) => {
        const parameter = getAnimationParameter(instances.get(id))!;
        return scope.getName(parameter.id, parameter.name);
      });
      return `<AnimationBindings groups={${JSON.stringify(binding.groups)}}${binding.target ? " target" : ""}${binding.names.has(showAttribute) ? " conditional" : ""}>{([${names.join(",")}]) => <>${element}</>}</AnimationBindings>\n`;
    },
  };
};
