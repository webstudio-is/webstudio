import { useLayoutEffect } from "react";
import { Box, theme } from "@webstudio-is/design-system";
import type { Instance } from "@webstudio-is/sdk";
import { Lottie } from "@webstudio-is/sdk-components-react/metas";
import {
  $allSelectedInstanceSelectors,
  $authPermit,
  $registeredComponentMetas,
  getInstanceKey,
  selectInstance,
  setPropOptions,
} from "~/shared/nano-states";
import { $assets, $instances, $props } from "~/shared/sync/data-stores";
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
    const permit = $authPermit.get();
    const props = $props.get();
    const assets = $assets.get();
    $authPermit.set("build");
    $assets.set(
      new Map(assets).set("animation", {
        id: "animation",
        projectId: "project",
        type: "file",
        name: "DarkLightInteractiveToggleWithExtendedTransitions.lottie",
        format: "lottie",
        size: 100,
        meta: {},
        createdAt: "",
      })
    );
    $props.set(
      new Map(props).set("source", {
        id: "source",
        instanceId: instance.id,
        name: "src",
        type: "asset",
        value: "animation",
      })
    );
    $registeredComponentMetas.set(new Map(metas).set("Lottie", Lottie));
    $instances.set(new Map(instances).set(instance.id, instance));
    selectInstance([instance.id]);
    setPropOptions(instance.id, {
      animationId: {
        options: ["Intro with a long transition", "Outro"],
        value: "Intro with a long transition",
      },
      stateMachine: { options: ["StateMachine1"], value: "StateMachine1" },
      inputs: {
        options: [],
        properties: {
          enabled: { type: "boolean", control: "boolean", required: false },
        },
      },
    });
    return () => {
      setPropOptions(instance.id, undefined);
      $allSelectedInstanceSelectors.set(selected);
      $authPermit.set(permit);
      $props.set(props);
      $assets.set(assets);
      $instances.set(instances);
      $registeredComponentMetas.set(metas);
    };
  }, []);
  return (
    <Box css={{ width: theme.sizes.sidebarWidth, maxWidth: "100%" }}>
      <PropsSectionContainer
        selectedInstance={instance}
        selectedInstanceKey={getInstanceKey([instance.id])}
      />
    </Box>
  );
};
