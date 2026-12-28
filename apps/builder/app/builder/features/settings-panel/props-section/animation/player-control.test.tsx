import { getPropRowField } from "@webstudio-is/sdk/runtime";
import {
  blockBodyComponent,
  blockComponent,
  encodeDataSourceVariable,
  type Prop,
  type Instance,
} from "@webstudio-is/sdk";
import { $externalContentRoots } from "~/shared/external-content-mutations";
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
  $builderMode,
  $propValuesByInstanceSelector,
  $memoryProps,
  $propValuesByInstanceSelectorWithMemoryProps,
  $registeredComponentMetas,
  $selectedPageId,
  getInstanceKey,
  selectInstance,
  setPropOptions,
} from "~/shared/nano-states";
import { $assets, $instances, $props, $pages } from "~/shared/sync/data-stores";
import { BooleanControl } from "../../controls/boolean";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { PropsSectionContainer } from "../props-section";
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
  const assets = $assets.get();
  const selectedPageId = $selectedPageId.get();
  const metas = $registeredComponentMetas.get();
  const permit = $authPermit.get();
  try {
    $pages.set(
      createDefaultPages({ rootInstanceId: "outer", homePageId: "home" })
    );
    $selectedPageId.set("home");
    $assets.set(
      new Map([
        [
          "asset",
          {
            id: "asset",
            projectId: "project",
            type: "file",
            name: "star.lottie",
            format: "lottie",
            size: 100,
            meta: {},
            createdAt: "",
            description: "A spinning star",
          },
        ],
      ])
    );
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
      const field = name === "group" ? "Group" : "Animation";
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
    act(() => {
      executeRuntimeMutation({
        id: "instances.updateProps",
        input: {
          updates: [
            {
              instanceId: "player",
              name: "src",
              type: "asset",
              value: "asset",
            },
          ],
        },
      });
    });
    await act(async () => {
      root.render(
        <TooltipProvider>
          <PropsSectionContainer
            selectedInstance={$instances.get().get("player")!}
            selectedInstanceKey={getInstanceKey([
              "player",
              "inner",
              "section",
              "outer",
            ])}
          />
        </TooltipProvider>
      );
    });
    await expect.poll(() => container.textContent).toContain("Source");
    const labels = Array.from(container.querySelectorAll("button, label"));
    const findLabel = (name: string) =>
      labels.find((label) => label.textContent?.trim() === name);
    const source = findLabel("Source");
    expect(source).toBeDefined();
    expect(findLabel("Alt")).toBeDefined();
    for (const name of ["Group", "Animation", "Timeline"]) {
      const label = findLabel(name);
      expect(label).toBeDefined();
      expect(
        label!.compareDocumentPosition(source!) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).not.toBe(0);
    }
    await expect
      .poll(() =>
        Array.from(
          container.querySelectorAll("textarea"),
          (input) => input.value
        )
      )
      .toContain("A spinning star");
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
    expect(settings().has("group")).toBe(false);
    expect(settings().has("animation")).toBe(false);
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
    expect(settings().has("group")).toBe(false);
    expect(settings().has("animation")).toBe(false);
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
    $selectedPageId.set(selectedPageId);
    $assets.set(assets);
  }
});

test("adds, connects and removes Rive properties independently", async () => {
  const container = document.createElement("div");
  container.style.cssText = "width: 300px; height: 75vh; overflow: auto";
  document.body.appendChild(container);
  const root = createRoot(container);
  const group = "@webstudio-is/sdk-components-animation:AnimateChildren";
  const instances = $instances.get();
  const props = $props.get();
  const pages = $pages.get();
  const selectedPageId = $selectedPageId.get();
  const metas = $registeredComponentMetas.get();
  const permit = $authPermit.get();
  const selector = ["rive", "outer"];
  const player: Instance = {
    id: "rive",
    type: "instance",
    component: "Rive",
    children: [],
  };
  try {
    $pages.set(
      createDefaultPages({ rootInstanceId: "outer", homePageId: "home" })
    );
    $selectedPageId.set("home");
    $instances.set(
      new Map<string, Instance>([
        ["rive", player],
        [
          "outer",
          {
            id: "outer",
            type: "instance",
            component: group,
            label: "Cards",
            children: [{ type: "id", value: "rive" }],
          },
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
              type: "scroll",
              animations: ["Fade", "Rotate"].map((name) => ({
                name,
                timing: {},
                keyframes: [],
              })),
            },
          },
        ],
      ])
    );
    $registeredComponentMetas.set(componentMetas);
    $authPermit.set("build");
    selectInstance(selector);
    setPropOptions(selector.join(","), {
      number: { options: ["apple/stockChange", "tesla/stockChange"] },
      riveBoolean: { options: ["enabled"] },
      riveColor: { options: ["rootColor"] },
    });
    await act(async () =>
      root.render(
        <TooltipProvider>
          <PropsSectionContainer
            selectedInstance={player}
            selectedInstanceKey={getInstanceKey(selector)}
          />
        </TooltipProvider>
      )
    );
    const choose = async (label: string, value: string) => {
      const field = [
        ...container.querySelectorAll<HTMLElement>('[role="combobox"]'),
      ].findLast((item) => item.textContent?.trim() === label);
      expect(field).toBeDefined();
      field!.scrollIntoView({ block: "center" });
      await act(async () => userEvent.click(field!));
      const option = [
        ...document.querySelectorAll<HTMLElement>('[role="option"]'),
      ].find((item) => item.textContent?.trim() === value);
      expect(option).toBeDefined();
      await act(async () => userEvent.click(option!));
    };
    await choose("Add property", "apple/stockChange");
    const rows = () =>
      [...$props.get().values()].filter((prop) => prop.instanceId === "rive");
    await choose("None", "Cards");
    await choose("Fade", "Rotate");
    expect(rows().find((prop) => prop.name.endsWith("-animation"))?.value).toBe(
      "Rotate"
    );
    expect(container.textContent).toContain("Start");
    expect(container.textContent).toContain("End");
    await choose("Add property", "enabled");
    await choose("None", "Cards");
    const start = container.querySelector<HTMLInputElement>(
      'input[aria-label="Start"]'
    );
    expect(start).toBeTruthy();
    await act(async () => userEvent.fill(start!, "50%"));
    await act(async () => userEvent.keyboard("{Enter}"));
    await expect
      .poll(() => rows().find((prop) => prop.name.endsWith("-start"))?.value)
      .toBe(0.5);
    const remove = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Remove"
    );
    await act(async () => userEvent.click(remove!));
    expect(rows().map((prop) => prop.value)).toEqual([
      "enabled",
      "outer",
      "Fade",
      0.5,
    ]);
    await choose("Add property", "rootColor");
    expect(container.querySelectorAll("color-input")).toHaveLength(1);
    await choose("None", "Cards");
    const colors = container.querySelectorAll("color-input");
    expect(colors).toHaveLength(2);
    const instanceKey = getInstanceKey(selector);
    const colorName = rows().find((prop) => prop.value === "rootColor")!.name;
    const endName = getPropRowField(colorName)!.prefix + "end";
    const saved = () => rows().find((prop) => prop.name === endName)?.value;
    const preview = () =>
      $memoryProps.get().get(instanceKey)?.get(endName)?.value;
    const change = (value: string) =>
      act(() => {
        colors[1].dispatchEvent(
          new CustomEvent("change", { detail: { value, colorspace: "hex" } })
        );
      });
    act(() => {
      colors[1].dispatchEvent(new Event("open"));
    });
    change("#0070ff");
    expect(
      $propValuesByInstanceSelectorWithMemoryProps
        .get()
        .get(instanceKey)
        ?.get(endName)
    ).toBe("#0070ff");
    expect(saved()).toBeUndefined();
    act(() => {
      document.dispatchEvent(new Event("pointerup"));
      colors[1].dispatchEvent(new Event("close"));
    });
    expect(preview()).toBeUndefined();
    expect(saved()).toBe("#0070ff");
    act(() => {
      colors[1].dispatchEvent(new Event("open"));
    });
    change("#23567a");
    expect(preview()).toBe("#23567a");
    change("#0070ff");
    expect(preview()).toBeUndefined();
    change("#23567a");
    // Options are cleared while a new file is loading, then replaced by the selected artboard.
    act(() => setPropOptions(selector.join(","), undefined));
    expect(container.querySelector('[role="alert"]')).toBeNull();
    act(() =>
      setPropOptions(selector.join(","), {
        riveBoolean: { options: ["enabled"] },
      })
    );
    expect(container.textContent).toContain("rootColor");
    expect(container.querySelectorAll("color-input")).toHaveLength(0);
    act(() =>
      setPropOptions(selector.join(","), {
        riveBoolean: { options: ["enabled"] },
        riveColor: { options: ["rootColor"] },
      })
    );
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelectorAll("color-input")).toHaveLength(2);
    expect(preview()).toBeUndefined();
    expect(saved()).toBe("#0070ff");
  } finally {
    act(() => root.unmount());
    container.remove();
    setPropOptions(selector.join(","), undefined);
    selectInstance(undefined);
    $registeredComponentMetas.set(metas);
    $authPermit.set(permit);
    $props.set(props);
    $instances.set(instances);
    $pages.set(pages);
    $selectedPageId.set(selectedPageId);
  }
});

test("shows only the writable Rive field in Content mode", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const selector = ["rive", "block"];
  const key = getInstanceKey(selector);
  const player: Instance = {
    type: "instance",
    id: "rive",
    component: "Rive",
    children: [],
  };
  const instances = $instances.get();
  const props = $props.get();
  const permit = $authPermit.get();
  const mode = $builderMode.get();
  const metas = $registeredComponentMetas.get();
  const roots = $externalContentRoots.get();
  const values = $propValuesByInstanceSelector.get();
  try {
    $registeredComponentMetas.set(componentMetas);
    $instances.set(
      new Map<string, Instance>([
        [
          "block",
          {
            type: "instance",
            id: "block",
            component: blockComponent,
            children: [
              { type: "id", value: "rive" },
              { type: "id", value: "body" },
            ],
          },
        ],
        [
          "body",
          {
            type: "instance",
            id: "body",
            component: blockBodyComponent,
            children: [],
          },
        ],
        ["rive", player],
      ])
    );
    const fields: Prop[] = [
      {
        id: "document",
        instanceId: "block",
        type: "parameter",
        name: "document",
        value: "doc",
      },
      {
        id: "source",
        instanceId: "block",
        type: "asset",
        name: "src",
        value: "article",
      },
      {
        id: "name",
        instanceId: "rive",
        type: "string",
        name: "rive-a-name",
        value: "title",
      },
      {
        id: "value",
        instanceId: "rive",
        type: "expression",
        name: "rive-a-value",
        value: encodeDataSourceVariable("doc") + ".frontmatter.title",
        mode: "readwrite",
      },
      {
        id: "hidden",
        instanceId: "rive",
        type: "string",
        name: "rive-b-name",
        value: "subtitle",
      },
    ];
    $props.set(new Map(fields.map((field) => [field.id, field])));
    $externalContentRoots.set(
      new Map([
        [
          "root",
          {
            blockInstanceId: "block",
            instanceIds: new Set(["rive"]),
            mutationRevision: 0,
            document: {
              frontmatter: { properties: { title: "Title" } },
              children: [],
            },
          },
        ],
      ])
    );
    $authPermit.set("edit");
    $builderMode.set("content");
    selectInstance(selector);
    setPropOptions(selector.join(","), {
      riveString: { options: ["title", "subtitle", "other"] },
    });
    await act(async () =>
      root.render(
        <TooltipProvider>
          <PropsSectionContainer
            selectedInstance={player}
            selectedInstanceKey={key}
          />
        </TooltipProvider>
      )
    );
    act(() =>
      $propValuesByInstanceSelector.set(
        new Map([
          [
            key,
            new Map([
              ["rive-a-name", "title"],
              ["rive-a-value", "Title"],
              ["rive-b-name", "subtitle"],
            ]),
          ],
        ])
      )
    );
    expect(container.querySelector("textarea")?.value).toBe("Title");
    expect(container.querySelector("textarea")).not.toBeDisabled();
    for (const label of [
      "Group",
      "Animation",
      "Remove",
      "Add property",
      "subtitle",
    ]) {
      expect(container.textContent).not.toContain(label);
    }
  } finally {
    act(() => root.unmount());
    container.remove();
    setPropOptions(selector.join(","), undefined);
    selectInstance(undefined);
    $builderMode.set(mode);
    $authPermit.set(permit);
    $externalContentRoots.set(roots);
    $registeredComponentMetas.set(metas);
    $props.set(props);
    $instances.set(instances);
    $propValuesByInstanceSelector.set(values);
  }
});
