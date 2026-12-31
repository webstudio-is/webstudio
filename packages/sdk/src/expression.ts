import { transpileExpression } from "@webstudio-is/expression";
import type { DataSource, DataSources } from "./schema/data-sources";
import type { Prop } from "./schema/props";
import type { Scope } from "./scope";
import { ROOT_INSTANCE_ID } from "./instances-utils";

export const SYSTEM_VARIABLE_ID = ":system";

export const systemParameter: DataSource = {
  id: SYSTEM_VARIABLE_ID,
  scopeInstanceId: ROOT_INSTANCE_ID,
  type: "parameter",
  name: "system",
};

const dataSourceVariablePrefix = "$ws$dataSource$";

// Data source ids use nanoid's URL alphabet, which contains dashes. Encode
// dashes so the persisted id can be embedded in a valid JavaScript identifier.
export const encodeDataVariableId = (id: string) => {
  if (id === SYSTEM_VARIABLE_ID) {
    return "$ws$system";
  }
  const encoded = id.replaceAll("-", "__DASH__");
  return `${dataSourceVariablePrefix}${encoded}`;
};
export { encodeDataVariableId as encodeDataSourceVariable };

export const decodeDataVariableId = (name: string) => {
  if (name === "$ws$system") {
    return SYSTEM_VARIABLE_ID;
  }
  if (name.startsWith(dataSourceVariablePrefix)) {
    const encoded = name.slice(dataSourceVariablePrefix.length);
    return encoded.replaceAll("__DASH__", "-");
  }
  return;
};
export { decodeDataVariableId as decodeDataSourceVariable };

export const generateExpression = ({
  expression,
  dataSources,
  usedDataSources,
  scope,
}: {
  expression: string;
  dataSources: DataSources;
  usedDataSources: DataSources;
  scope: Scope;
}) =>
  transpileExpression({
    expression,
    executable: true,
    replaceVariable: (identifier) => {
      const depId = decodeDataVariableId(identifier);
      let dep = depId ? dataSources.get(depId) : undefined;
      if (depId === SYSTEM_VARIABLE_ID) {
        dep = systemParameter;
      }
      if (dep) {
        usedDataSources.set(dep.id, dep);
        return scope.getName(dep.id, dep.name);
      }
      return "undefined";
    },
  });

// A stale write invalidates only its step. Collect dependencies per step so
// the surviving code never imports values or calls setters for a skipped one.
export const generateActionSteps = ({
  steps,
  canWrite,
  argumentName,
  variableName,
}: {
  steps: Extract<Prop, { type: "action" }>["value"];
  canWrite: (id: string) => boolean;
  argumentName?: (name: string) => string;
  variableName?: (id: string) => string;
}) => {
  const getters = new Set<string>();
  const setters = new Set<string>();
  let args: string[] = [];
  let assignersCode = "";
  for (const step of steps) {
    const reads = new Set<string>();
    const writes = new Set<string>();
    const code = transpileExpression({
      expression: step.code,
      executable: true,
      replaceVariable(identifier, assignee) {
        if (step.args.includes(identifier)) {
          return argumentName?.(identifier);
        }
        const id = decodeDataVariableId(identifier);
        if (!id) {
          return;
        }
        reads.add(id);
        if (assignee) {
          writes.add(id);
        }
        return variableName?.(id);
      },
    });
    if (Array.from(writes).some((id) => !canWrite(id))) {
      continue;
    }
    args = step.args;
    reads.forEach((id) => getters.add(id));
    writes.forEach((id) => setters.add(id));
    // A leading "(" or "[" can otherwise continue the preceding expression.
    assignersCode += `${assignersCode ? ";" : ""}${code}\n`;
  }
  // An authored empty action still renders an empty handler.
  if (!assignersCode && steps.length) {
    return;
  }
  return { args, assignersCode, getters, setters };
};

/** Execute a static expression generated and controlled by Webstudio. */
export const executeExpression = (expression: undefined | string) => {
  try {
    const fn = new Function(`return (${expression})`);
    return fn();
  } catch {
    // Invalid and non-static expressions have no value here.
  }
};
