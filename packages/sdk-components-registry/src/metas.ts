import { getPropRowField, getObjectPropOwner } from "@webstudio-is/sdk/runtime";
import {
  coreMetas,
  type Instance,
  type WsComponentMeta,
} from "@webstudio-is/sdk";
import { componentMetaLibraries, getComponentName } from "./shared";

export const componentMetas = new Map<Instance["component"], WsComponentMeta>(
  Object.entries(coreMetas)
);

for (const library of componentMetaLibraries) {
  for (const [exportName, meta] of Object.entries(library.metas)) {
    componentMetas.set(getComponentName(library, exportName), meta);
  }
}

export const getAncestorReferenceMeta = (
  component: string | undefined,
  propName: string,
  value?: string
) => {
  const props = component ? componentMetas.get(component)?.props : undefined;
  const owner =
    props && !props[propName] && propName.includes("-")
      ? getObjectPropOwner(propName, Object.entries(props))
      : undefined;
  const row = props?.[propName]
    ? undefined
    : getPropRowField(
        propName,
        owner && propName.startsWith(owner + "-")
          ? { namespace: owner }
          : undefined
      );
  const prop = props?.[row?.field ?? propName];
  if (
    prop?.control === "select" &&
    prop.ancestorReference &&
    (value === undefined || !prop.options.includes(value))
  ) {
    const reference = prop.ancestorReference;
    if (!row) {
      return reference;
    }
    if (
      Array.isArray(reference.rowNamespace)
        ? reference.rowNamespace.includes(row.namespace)
        : row.namespace === reference.rowNamespace
    ) {
      return {
        ...reference,
        selectionProp: row.prefix + reference.selectionProp,
      };
    }
  }
};

export { animationComponentNamespace, radixComponentNamespace } from "./shared";
