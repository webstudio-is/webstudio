import { getModelProperties } from "@webstudio-is/sdk-components-react/rive-options";
import { createPropValue } from "@webstudio-is/project-build/runtime";
import { useLayoutEffect } from "react";
import { Box, theme } from "@webstudio-is/design-system";
import type { Instance, Prop } from "@webstudio-is/sdk";
import { componentMetas } from "@webstudio-is/sdk-components-registry/metas";
import {
  $allSelectedInstanceSelectors,
  $authPermit,
  $registeredComponentMetas,
  getInstanceKey,
  selectInstance,
  setPropOptions,
} from "~/shared/nano-states";
import { $instances, $props } from "~/shared/sync/data-stores";
import { PropsSectionContainer } from "./props-section/props-section";

export default { title: "Settings panel/Rive" };

const player: Instance = {
  id: "rive",
  type: "instance",
  component: "Rive",
  children: [],
};
const group: Instance = {
  id: "stocks",
  type: "instance",
  component: "@webstudio-is/sdk-components-animation:AnimateChildren",
  label: "Stocks",
  children: [{ type: "id", value: player.id }],
};
const selector = [player.id, group.id];
const action: Prop = {
  id: "action",
  name: "action",
  instanceId: group.id,
  type: "animationAction",
  value: {
    type: "scroll",
    animations: ["Price", "Background", "Details"].map((name) => ({
      name,
      timing: {},
      keyframes: [],
    })),
  },
};

export const MultipleProperties = () => {
  useLayoutEffect(() => {
    const metas = $registeredComponentMetas.get();
    const instances = $instances.get();
    const props = $props.get();
    const permit = $authPermit.get();
    const selected = $allSelectedInstanceSelectors.get();
    const settings = new Map<string, Prop>([[action.id, action]]);
    for (const [name, value] of Object.entries({
      "modelProperties-a-path": ["apple", "stockChange"],
      "modelProperties-a-group": "stocks",
      "modelProperties-a-animation": "Price",
      "modelProperties-a-start": -25,
      "modelProperties-a-end": 100,
      "modelProperties-b-path": ["rootColor"],
      "modelProperties-b-group": "stocks",
      "modelProperties-b-animation": "Background",
      "modelProperties-b-start": "#233559",
      "modelProperties-b-end": "#6c87cb",
      "modelProperties-c-path": ["details"],
      "modelProperties-c-group": "stocks",
      "modelProperties-c-animation": "Details",
      "modelProperties-c-start": 0.5,
      "modelProperties-c-value": true,
    })) {
      const type = Array.isArray(value) ? "string[]" : typeof value;
      if (
        type === "number" ||
        type === "string" ||
        type === "boolean" ||
        type === "string[]"
      ) {
        settings.set(
          name,
          createPropValue({
            id: name,
            instanceId: player.id,
            name,
            type,
            value,
          })
        );
      }
    }
    $authPermit.set("build");
    $registeredComponentMetas.set(componentMetas);
    $instances.set(
      new Map(instances).set(player.id, player).set(group.id, group)
    );
    $props.set(settings);
    selectInstance(selector);
    const options = {
      artboard: { options: ["Main"], value: "Main" },
      stateMachine: { options: ["State Machine 1"], value: "State Machine 1" },
      number: { options: ["apple/stockChange", "tesla/stockChange"] },
      riveColor: { options: ["rootColor"] },
      riveBoolean: { options: ["details"] },
    };
    setPropOptions(selector.join(","), {
      ...options,
      modelProperties: { options: [], properties: getModelProperties(options) },
    });
    return () => {
      setPropOptions(selector.join(","), undefined);
      $allSelectedInstanceSelectors.set(selected);
      $props.set(props);
      $instances.set(instances);
      $registeredComponentMetas.set(metas);
      $authPermit.set(permit);
    };
  }, []);
  return (
    <Box css={{ width: theme.sizes.sidebarWidth }}>
      <PropsSectionContainer
        selectedInstance={player}
        selectedInstanceKey={getInstanceKey(selector)}
      />
    </Box>
  );
};
