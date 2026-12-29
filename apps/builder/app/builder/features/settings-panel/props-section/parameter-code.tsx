import type { Prop } from "@webstudio-is/sdk";
import equal from "fast-deep-equal";
import type { ObjectPropNode } from "@webstudio-is/sdk/runtime";
import {
  propValueInput,
  type PropValueInput,
} from "@webstudio-is/project-build/runtime";
import {
  parseShader,
  parseShaderParameters,
  shaderColor,
  textureUrl,
} from "@webstudio-is/sdk-components-react/shader-options";
import {
  executeRuntimeMutationSequence,
  type RuntimeMutationOperation,
} from "~/shared/instance-utils/data";
import { CodeControl, type CodeControlBehavior } from "../controls/code";
import { PropertyLabelContext } from "../property-label";
import type { ObjectContext } from "./object-control";

const message = "Check the parameter names and JSON values.";

export const ParameterCode = ({
  context,
  node,
  source,
  preset,
}: {
  context: ObjectContext;
  node: ObjectPropNode;
  source?: Prop;
  preset: boolean;
}) => {
  const { namespace, instanceId, computed, saved, options } = context;
  const root = saved.has(namespace);
  const prop = preset ? undefined : source;
  const target = preset ? namespace : "parameters";
  const raw = prop?.type === "expression" ? computed.get(target) : prop?.value;
  const base = parseShaderParameters(raw ?? "{}");
  const values = { ...base };
  const properties = options?.[namespace]?.properties ?? {};
  const rows = new Map<string, string>();
  for (const [name, child] of node.children) {
    if (root || !child.prefix || !Object.hasOwn(properties, name)) {
      continue;
    }
    const field = child.prefix + "value";
    rows.set(name, child.prefix);
    values[name] = saved.has(field)
      ? computed.get(field)
      : (properties[name].defaultValue ?? base?.[name]);
  }

  // The source defines inputs for pasted shaders and files. Keep row edits
  // separate so removing an override still restores its original default.
  const plan = (input: unknown) => {
    const next = parseShaderParameters(input);
    if (!next) {
      return;
    }
    const updates: PropValueInput[] = [];
    const deletions: { instanceId: string; name: string }[] = [];
    const inputs = { ...next };
    for (const name of new Set([...rows.keys(), ...Object.keys(next)])) {
      const prefix = rows.get(name);
      const field = prefix && prefix + "value";
      const previous = field && saved.get(field);
      if (!preset && !field) {
        continue;
      }
      const value = next[name];
      if (!preset && base && Object.hasOwn(base, name)) {
        inputs[name] = base[name];
      } else {
        delete inputs[name];
      }
      if (value === values[name]) {
        continue;
      }
      if (
        previous &&
        (previous.type === "expression" || previous.type === "asset")
      ) {
        return;
      }
      if (prefix && field && !Object.hasOwn(next, name)) {
        if (previous) {
          deletions.push({ instanceId, name: field });
        }
        if (
          !["group", "animation", "start", "end"].some((key) =>
            saved.has(prefix + key)
          )
        ) {
          deletions.push({ instanceId, name: prefix + "path" });
        }
        continue;
      }
      const meta = properties[name];
      if (
        !Object.hasOwn(properties, name) ||
        (meta.control === "file" && textureUrl(value) === undefined) ||
        (typeof value === "number" && !Number.isFinite(value)) ||
        (meta.control === "select" && !meta.options.includes(String(value))) ||
        (meta.control === "color" && !shaderColor(value))
      ) {
        return;
      }
      let key = field;
      if (!key) {
        const prefix = context.createRowPrefix(namespace);
        if (!prefix) {
          return;
        }
        updates.push({
          instanceId,
          name: prefix + "path",
          type: "string[]",
          value: [name],
        });
        key = prefix + "value";
      }
      const update = propValueInput.safeParse({
        instanceId,
        name: key,
        type: meta.type,
        value,
      });
      if (!update.success) {
        return;
      }
      updates.push(update.data);
    }
    if (!preset && !equal(inputs, base)) {
      if (!parseShader({ parameters: inputs })) {
        return;
      }
      updates.push({
        instanceId,
        name: target,
        type: "string",
        value: JSON.stringify(inputs),
      });
    }
    const operations: RuntimeMutationOperation[] = [];
    if (deletions.length) {
      operations.push({ id: "instances.deleteProps", input: { deletions } });
    }
    if (updates.length) {
      operations.push({ id: "instances.updateProps", input: { updates } });
    }
    return operations;
  };

  const behavior: CodeControlBehavior = {
    formatValue: (value) =>
      typeof value === "string" ? value : JSON.stringify(value, null, 2),
    processValue: (value) => {
      const operations = plan(value);
      if (!operations) {
        return { success: false, issue: { message, value } };
      }
      return {
        success: true,
        commit: () => {
          if (operations.length) {
            executeRuntimeMutationSequence(operations);
          }
        },
      };
    },
    validateBinding: (value) => {
      const parameters = parseShaderParameters(value);
      if (
        !parameters ||
        (preset ? typeof value === "string" : !parseShader({ parameters }))
      ) {
        return message;
      }
    },
    // Reset must remain possible even when the binding produces invalid JSON.
    getFixedValue: (value) => ({
      success: true,
      value:
        typeof value === "string"
          ? value
          : JSON.stringify(parseShaderParameters(value) ?? {}),
    }),
  };
  return (
    <PropertyLabelContext.Provider value="Code">
      <CodeControl
        instanceId={instanceId}
        propName={target}
        prop={prop}
        meta={{
          required: false,
          type: "string",
          control: "code",
          language: "json",
        }}
        allowReplace={!root && !node.children.size}
        computedValue={
          base ? (preset ? values : JSON.stringify(values, null, 2)) : raw
        }
        behavior={behavior}
        onChange={(update) => context.onChange(target, update)}
      />
    </PropertyLabelContext.Provider>
  );
};
