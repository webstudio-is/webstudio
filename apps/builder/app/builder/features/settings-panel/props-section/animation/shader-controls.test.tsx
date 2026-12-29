import { renderToStaticMarkup } from "react-dom/server";
import { test, expect } from "vitest";
import { componentMetas } from "@webstudio-is/sdk-components-registry/metas";
import {
  $registeredComponentMetas,
  $selectedInstanceSelector,
  selectInstance,
} from "~/shared/nano-states";
import { $instances, $props } from "~/shared/sync/data-stores";
import { PlayerControl } from "./player-control";

test("Shader shows Speed unless a timeline resolves to a group with animations", ({
  onTestFinished,
}) => {
  const selector = $selectedInstanceSelector.get();
  const instances = $instances.get();
  const props = $props.get();
  const metas = $registeredComponentMetas.get();
  onTestFinished(() => {
    $instances.set(instances);
    $props.set(props);
    $registeredComponentMetas.set(metas);
    selectInstance(selector);
  });
  $registeredComponentMetas.set(componentMetas);
  $instances.set(
    new Map([
      [
        "group",
        {
          id: "group",
          type: "instance",
          component: "@webstudio-is/sdk-components-animation:AnimateChildren",
          children: [{ type: "id", value: "shader" }],
        },
      ],
      [
        "shader",
        { id: "shader", type: "instance", component: "Shader", children: [] },
      ],
    ])
  );
  selectInstance(["shader", "group"]);
  const controls = (group: string) =>
    renderToStaticMarkup(
      <>
        {["speed", "frame", "parameter", "startValue", "endValue"].map(
          (name) => (
            <PlayerControl
              component="Shader"
              key={name}
              name={name}
              instanceId="shader"
              values={
                new Map<string, unknown>([
                  ["group", group],
                  ["timeline", true],
                ])
              }
            >
              {name}
            </PlayerControl>
          )
        )}
      </>
    );
  expect(controls("nearest")).toBe("speedframe");
  $props.set(
    new Map([
      [
        "action",
        {
          id: "action",
          instanceId: "group",
          name: "action",
          type: "animationAction",
          value: { type: "view", animations: [{ timing: {}, keyframes: [] }] },
        },
      ],
    ])
  );
  expect(controls("missing")).toBe("speedframe");
  expect(controls("nearest")).toBe("parameterstartValueendValue");
  expect(controls("group")).toBe("parameterstartValueendValue");
});
