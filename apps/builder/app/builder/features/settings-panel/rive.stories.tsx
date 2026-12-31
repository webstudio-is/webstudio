import { getModelProperties } from "@webstudio-is/sdk-components-react/rive-options";
import { useLayoutEffect } from "react";
import { Box, theme } from "@webstudio-is/design-system";
import {
  animationVariableId,
  encodeDataVariableId,
  type Instance,
  type Prop,
} from "@webstudio-is/sdk";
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
    const stocks = encodeDataVariableId(animationVariableId(group.id));
    for (const [id, path, value] of [
      ["a", ["apple", "stockChange"], stocks + ".Price.progress * 125 - 25"],
      [
        "b",
        ["rootColor"],
        stocks + '.Background.progress >= 0.5 ? "#6c87cb" : "#233559"',
      ],
      ["c", ["details"], stocks + ".Details.progress >= 0.5"],
    ] satisfies [string, string[], string][]) {
      const prefix = "modelProperties-" + id;
      const pathName = prefix + "-path";
      const valueName = prefix + "-value";
      settings.set(pathName, {
        id: pathName,
        instanceId: player.id,
        name: pathName,
        type: "string[]",
        value: path,
      });
      settings.set(valueName, {
        id: valueName,
        instanceId: player.id,
        name: valueName,
        type: "expression",
        value,
      });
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
