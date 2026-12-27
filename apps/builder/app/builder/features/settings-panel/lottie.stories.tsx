import { useLayoutEffect } from "react";
import { Box, theme } from "@webstudio-is/design-system";
import type { Instance } from "@webstudio-is/sdk";
import { Lottie } from "@webstudio-is/sdk-components-react/metas";
import {
  $allSelectedInstanceSelectors,
  $registeredComponentMetas,
  getInstanceKey,
  selectInstance,
  setPropOptions,
} from "~/shared/nano-states";
import { $instances } from "~/shared/sync/data-stores";
import { PropsSectionContainer } from "./props-section/props-section";

export default { title: "Settings panel/Lottie" };

const instance: Instance = {
  id: "player",
  type: "instance",
  component: "Lottie",
  children: [],
};

export const MultipleAnimations = () => {
  useLayoutEffect(() => {
    const metas = $registeredComponentMetas.get();
    const instances = $instances.get();
    const selected = $allSelectedInstanceSelectors.get();
    $registeredComponentMetas.set(new Map(metas).set("Lottie", Lottie));
    $instances.set(new Map(instances).set(instance.id, instance));
    selectInstance([instance.id]);
    setPropOptions(instance.id, {
      animationId: { options: ["intro", "outro"], value: "intro" },
    });
    return () => {
      setPropOptions(instance.id, undefined);
      $allSelectedInstanceSelectors.set(selected);
      $instances.set(instances);
      $registeredComponentMetas.set(metas);
    };
  }, []);
  return (
    <Box css={{ width: theme.sizes.sidebarWidth }}>
      <PropsSectionContainer
        selectedInstance={instance}
        selectedInstanceKey={getInstanceKey([instance.id])}
      />
    </Box>
  );
};
