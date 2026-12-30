import { useStore } from "@nanostores/react";
import { getAnimationBindings, showAttribute } from "@webstudio-is/react-sdk";
import { animationVariableId } from "@webstudio-is/sdk";
import { AnimationBindings } from "@webstudio-is/sdk-components-react/player-progress";
import { computed } from "nanostores";
import type { ReactNode } from "react";
import { InstanceBindings, type InstanceBinding } from "~/canvas/elements";
import { $instances, $props } from "~/shared/sync/data-stores";

const $bindings = computed([$instances, $props], (instances, props) => {
  const bindings = new Map<string, InstanceBinding>();
  for (const [id, { names, groups, target }] of getAnimationBindings(
    instances,
    props
  )) {
    bindings.set(id, {
      names,
      variableIds: groups.map(animationVariableId),
      render: (children) => (
        <AnimationBindings
          target={target}
          conditional={names.has(showAttribute)}
          groups={groups}
        >
          {children}
        </AnimationBindings>
      ),
    });
  }
  return bindings;
});

export const CanvasAnimationBindings = ({
  children,
}: {
  children: ReactNode;
}) => (
  <InstanceBindings.Provider value={useStore($bindings)}>
    {children}
  </InstanceBindings.Provider>
);
