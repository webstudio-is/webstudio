import { getObjectPropRow } from "@webstudio-is/sdk/runtime";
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
  const metas =
    props && !props[propName] && propName.includes("-")
      ? Object.entries(props)
      : undefined;
  const row = metas && getObjectPropRow(propName, metas);
  const prop = props?.[row?.field ?? propName];
  if (
    prop?.control === "select" &&
    prop.ancestorReference &&
    (value === undefined || !prop.options.includes(value))
  ) {
    const reference = prop.ancestorReference;
    if (!row || !metas) {
      return reference;
    }
    const selectionProp = row.prefix + reference.selectionProp;
    const object = props?.[row.namespace];
    if (
      object?.control === "object" &&
      object.rowFields?.includes(row.field) &&
      object.rowFields.includes(reference.selectionProp) &&
      getObjectPropRow(selectionProp, metas)?.namespace === row.namespace
    ) {
      return { ...reference, selectionProp };
    }
  }
};

export { animationComponentNamespace, radixComponentNamespace } from "./shared";
