import { registerContainers } from "~/shared/sync/sync-stores";
import { createDefaultPages } from "@webstudio-is/project-build";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { userEvent } from "@vitest/browser/context";
import { TooltipProvider } from "@webstudio-is/design-system";
import { componentMetas } from "@webstudio-is/sdk-components-registry/metas";
import {
  $authPermit,
  $registeredComponentMetas,
  selectInstance,
} from "~/shared/nano-states";
import { $instances, $props, $pages } from "~/shared/sync/data-stores";
import { BooleanControl } from "../../controls/boolean";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { PlayerControl } from "./player-control";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

registerContainers();

test("connects a nested Lottie to a named ancestor, chooses an entry by name and disconnects", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const group = "@webstudio-is/sdk-components-animation:AnimateChildren";
  const instances = $instances.get();
  const props = $props.get();
  const pages = $pages.get();
  const metas = $registeredComponentMetas.get();
  const permit = $authPermit.get();
  try {
    $pages.set(createDefaultPages({ rootInstanceId: "outer" }));
    $instances.set(
      new Map([
        [
          "outer",
          {
            id: "outer",
            type: "instance",
            component: group,
            label: "Cards",
            children: [{ type: "id", value: "section" }],
          },
        ],
        [
          "section",
          {
            id: "section",
            type: "instance",
            component: "Box",
            children: [{ type: "id", value: "inner" }],
          },
        ],
        [
          "inner",
          {
            id: "inner",
            type: "instance",
            component: group,
            label: "Logo",
            children: [
              { type: "id", value: "player" },
              { type: "id", value: "video" },
            ],
          },
        ],
        [
          "video",
          { id: "video", type: "instance", component: "Video", children: [] },
        ],
        [
          "player",
          { id: "player", type: "instance", component: "Lottie", children: [] },
        ],
      ])
    );
    $props.set(
      new Map([
        [
          "action",
          {
            id: "action",
            name: "action",
            type: "animationAction",
            instanceId: "outer",
            value: {
              type: "view",
              animations: [
                { name: "Fade", timing: {}, keyframes: [] },
                { name: "Rotate", timing: {}, keyframes: [] },
                { timing: {}, keyframes: [] },
                { name: "Legacy", timing: {}, keyframes: [] },
                { name: "Legacy", timing: {}, keyframes: [] },
              ],
            },
          },
        ],
      ])
    );
    $registeredComponentMetas.set(componentMetas);
    $authPermit.set("build");
    selectInstance(["player", "inner", "section", "outer"]);
    const settings = (id = "player") =>
      new Map(
        [...$props.get().values()]
          .filter((prop) => prop.instanceId === id)
          .map((prop) => [prop.name, prop.value])
      );
    const choose = async (name: string, label: string) => {
      await act(async () =>
        root.render(
          <TooltipProvider>
            <PlayerControl
              component="Lottie"
              instanceId="player"
              name={name}
              values={settings()}
            >
              {null}
            </PlayerControl>
          </TooltipProvider>
        )
      );
      const field = name === "group" ? "Animation group" : "Animation";
      expect(
        [...container.querySelectorAll("button")].some(
          (button) => button.textContent === field
        )
      ).toBe(true);
      const button = container.querySelector<HTMLElement>('[role="combobox"]')!;
      await act(async () => userEvent.click(button));
      const option = [
        ...document.querySelectorAll<HTMLElement>('[role="option"]'),
      ].find((item) => item.textContent?.trim() === label);
      if (label === "Logo") {
        expect(
          document.querySelector('[role="listbox"]')?.textContent
        ).not.toContain("Cards");
      }
      expect(option).toBeDefined();
      await act(async () => userEvent.click(option!));
    };
    await choose("group", "Cards");
    expect(settings().get("group")).toBe("outer");
    expect(settings().get("animation")).toBe("Fade");
    const timeline = async (id: string) => {
      const component = $instances.get().get(id)!.component;
      const meta = componentMetas.get(component)?.props?.timeline;
      if (meta?.control !== "boolean") {
        throw new Error();
      }
      const values = settings(id);
      await act(async () => {
        selectInstance([id, "inner", "section", "outer"]);
        root.render(
          <TooltipProvider>
            <PlayerControl
              component={component}
              name="timeline"
              instanceId={id}
              values={values}
            >
              <BooleanControl
                meta={meta}
                propName="timeline"
                prop={undefined}
                instanceId={id}
                computedValue={values.get("timeline")}
                onChange={(value) => {
                  if (value.type === "boolean") {
                    executeRuntimeMutation({
                      id: "instances.updateProps",
                      input: {
                        updates: [
                          { ...value, instanceId: id, name: "timeline" },
                        ],
                      },
                    });
                  }
                }}
              />
            </PlayerControl>
          </TooltipProvider>
        );
      });
      return container.querySelector<HTMLElement>('[role="switch"]')!;
    };
    act(() => {
      executeRuntimeMutation({
        id: "instances.updateProps",
        input: {
          updates: [
            {
              type: "string",
              name: "group",
              instanceId: "video",
              value: "outer",
            },
          ],
        },
      });
    });
    const videoSwitch = await timeline("video");
    await act(async () => userEvent.click(videoSwitch));
    expect((await timeline("video")).getAttribute("aria-checked")).toBe("true");
    expect((await timeline("player")).getAttribute("aria-checked")).toBe(
      "false"
    );
    expect(settings("video").get("animation")).toBe("Fade");
    await choose("animation", "Rotate");
    expect(settings().get("animation")).toBe("Rotate");
    await choose("animation", "3");
    expect(settings().get("animation")).toBe("3");
    await choose("animation", "Legacy (5)");
    expect(settings().get("animation")).toBe("Legacy 2");
    const action = $props.get().get("action");
    expect(
      action?.type === "animationAction" &&
        action.value.animations.map((entry) => entry.name)
    ).toEqual(["Fade", "Rotate", "3", "Legacy", "Legacy 2"]);
    await choose("group", "None");
    expect(settings().size).toBe(0);
    const tree = new Map($instances.get());
    tree.set("section", {
      type: "instance",
      component: "Slot",
      id: "section",
      children: [{ type: "id", value: "fragment" }],
    });
    tree.set("fragment", {
      type: "instance",
      component: "Fragment",
      id: "fragment",
      children: [{ type: "id", value: "inner" }],
    });
    act(() => {
      $instances.set(tree);
      selectInstance(["player", "inner", "fragment", "section", "outer"]);
    });
    await choose("group", "Logo");
    expect(settings().get("group")).toBe("inner");
    expect(settings().get("animation")).toBe("");
    const wrapped = new Map(tree);
    wrapped.set("inner", {
      ...tree.get("inner")!,
      children: [{ type: "id", value: "wrapper" }],
    });
    wrapped.set("wrapper", {
      id: "wrapper",
      type: "instance",
      component: "@webstudio-is/sdk-components-animation:VideoAnimation",
      children: [{ type: "id", value: "player" }],
    });
    act(() => {
      $instances.set(wrapped);
      selectInstance([
        "player",
        "wrapper",
        "inner",
        "fragment",
        "section",
        "outer",
      ]);
    });
    await choose("group", "None");
    expect(settings().size).toBe(0);
    act(() =>
      root.render(
        <PlayerControl
          component="Video"
          instanceId="player"
          name="group"
          values={settings()}
        >
          {null}
        </PlayerControl>
      )
    );
    expect(container.querySelector('[role="combobox"]')).toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
    selectInstance(undefined);
    $registeredComponentMetas.set(metas);
    $authPermit.set(permit);
    $props.set(props);
    $instances.set(instances);
    $pages.set(pages);
  }
});
