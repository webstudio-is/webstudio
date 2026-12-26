import type { Instance, Prop } from "@webstudio-is/sdk";

export const findProp = (
  props: Iterable<Prop>,
  instanceId: Instance["id"],
  name: Prop["name"]
) => {
  for (const prop of props) {
    if (prop.instanceId === instanceId && prop.name === name) {
      return prop;
    }
  }
};
