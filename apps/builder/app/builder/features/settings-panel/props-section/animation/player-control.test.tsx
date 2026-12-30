import "@webstudio-is/design-system/global.css";
import { getModelProperties } from "@webstudio-is/sdk-components-react/rive-options";
import {
  getShaderEffect,
  getShaderOptions,
  parseShader,
} from "@webstudio-is/sdk-components-react/shader-options";
import type { PropOptions } from "@webstudio-is/react-sdk/runtime";
import { getPropRowField } from "@webstudio-is/sdk/runtime";
import {
  blockBodyComponent,
  blockComponent,
  encodeDataSourceVariable,
  type Prop,
  type PropMeta,
  type Instance,
} from "@webstudio-is/sdk";
import { $externalContentRoots } from "~/shared/external-content-mutations";
import { registerContainers, serverSyncStore } from "~/shared/sync/sync-stores";
import { createDefaultPages } from "@webstudio-is/project-build";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { page, userEvent } from "@vitest/browser/context";
import { TooltipProvider } from "@webstudio-is/design-system";
import { componentMetas } from "@webstudio-is/sdk-components-registry/metas";
import {
  $authPermit,
  $builderMode,
  $propValuesByInstanceSelector,
  $memoryProps,
  $instancePropOptions,
  $propValuesByInstanceSelectorWithMemoryProps,
  $registeredComponentMetas,
  $selectedPageId,
  getInstanceKey,
  selectInstance,
  setPropOptions,
} from "~/shared/nano-states";
import {
  $dataSources,
  $assets,
  $instances,
  $props,
  $pages,
} from "~/shared/sync/data-stores";
import { BooleanControl } from "../../controls/boolean";
import { renderControl } from "../../controls/combined";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { PropsSectionContainer } from "../props-section";
import { PlayerControl } from "./player-control";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

registerContainers();

const expectPickerOver = (parent: HTMLElement, picker: HTMLElement) => {
  const panel = parent.getBoundingClientRect();
  const bounds = picker.getBoundingClientRect();
  expect
    .soft(bounds.left + bounds.width / 2)
    .toBeCloseTo(panel.left + panel.width / 2, 0);
  expect.soft(bounds.bottom).toBeLessThanOrEqual(window.innerHeight + 1);
};

test("previews a shader only on the selected instance and saves only a selection", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const instances = $instances.get();
  const props = $props.get();
  const pages = $pages.get();
  const selectedPageId = $selectedPageId.get();
  const metas = $registeredComponentMetas.get();
  const permit = $authPermit.get();
  const previews = $memoryProps.get();
  const shaderAssets = $assets.get();
  const values = $propValuesByInstanceSelector.get();
  const shader: Instance = {
    id: "shader",
    type: "instance",
    component: "Shader",
    children: [],
  };
  const other: Instance = {
    id: "other",
    type: "instance",
    component: "Shader",
    children: [],
  };
  const selector = ["shader", "root"];
  const key = getInstanceKey(selector);
  try {
    $pages.set(
      createDefaultPages({ rootInstanceId: "root", homePageId: "home" })
    );
    $selectedPageId.set("home");
    $instances.set(
      new Map<string, Instance>([
        [
          "root",
          {
            id: "root",
            type: "instance",
            component: "Box",
            children: [
              { type: "id", value: "shader" },
              { type: "id", value: "other" },
            ],
          },
        ],
        ["shader", shader],
        ["other", other],
      ])
    );
    $props.set(
      new Map([
        [
          "override",
          {
            id: "override",
            instanceId: shader.id,
            name: "parameterOverrides-example-path",
            type: "string[]",
            value: ["amount"],
          },
        ],
      ])
    );
    $registeredComponentMetas.set(componentMetas);
    $authPermit.set("build");
    selectInstance(selector);
    await act(async () =>
      root.render(
        <TooltipProvider delayDuration={0}>
          <PropsSectionContainer
            selectedInstance={shader}
            selectedInstanceKey={key}
          />
        </TooltipProvider>
      )
    );
    const select = page.getByRole("combobox", { name: "Shader" });
    const option = page.getByRole("option", { name: "Swirl", exact: true });
    await expect.element(select).toHaveTextContent("Inline");
    await act(async () => select.click());
    const file = page.getByRole("option", { name: "File" });
    const separator = file.element().nextElementSibling;
    expect(separator?.getAttribute("aria-hidden")).toBe("true");
    const preset = separator?.nextElementSibling;
    expect(preset?.getAttribute("role")).toBe("option");
    await act(async () => userEvent.keyboard("{ArrowDown}"));
    expect($memoryProps.get().get(key)?.get("shader")?.value).toBe("File");
    await act(async () => userEvent.keyboard("{ArrowDown}"));
    expect(document.activeElement).toBe(preset);
    expect($memoryProps.get().get(key)?.get("shader")?.value).toBe(
      preset?.textContent
    );
    await act(async () => option.hover());
    expect($memoryProps.get().get(key)?.get("shader")?.value).toBe("Swirl");
    expect(
      $memoryProps
        .get()
        .get(getInstanceKey(["other", "root"]))
        ?.get("shader")
    ).toBeUndefined();
    expect(
      [...$props.get().values()].some((prop) => prop.name === "shader")
    ).toBe(false);
    await act(async () => userEvent.keyboard("{Escape}"));
    expect($memoryProps.get().get(key)?.get("shader")).toBeUndefined();
    await act(async () => select.click());
    await act(async () => option.hover());
    expect($memoryProps.get().get(key)?.get("shader")?.value).toBe("Swirl");
    const otherSelector = ["other", "root"];
    await act(async () => {
      selectInstance(otherSelector);
      root.render(
        <TooltipProvider delayDuration={0}>
          <PropsSectionContainer
            selectedInstance={other}
            selectedInstanceKey={getInstanceKey(otherSelector)}
          />
        </TooltipProvider>
      );
    });
    expect($memoryProps.get().get(key)?.get("shader")).toBeUndefined();
    expect(
      $memoryProps.get().get(getInstanceKey(otherSelector))?.get("shader")
    ).toBeUndefined();
    await act(async () => {
      selectInstance(selector);
      root.render(
        <TooltipProvider delayDuration={0}>
          <PropsSectionContainer
            selectedInstance={shader}
            selectedInstanceKey={key}
          />
        </TooltipProvider>
      );
    });
    await act(async () => select.click());
    await act(async () => option.click());
    expect(
      [...$props.get().values()].find((prop) => prop.name === "shader")?.value
    ).toBe("Swirl");
    expect($memoryProps.get().get(key)?.get("shader")).toBeUndefined();
    act(() =>
      $propValuesByInstanceSelector.set(
        new Map([[key, new Map([["shader", "Swirl"]])]])
      )
    );
    expect(
      [
        ...container.querySelectorAll<HTMLInputElement>('input[type="number"]'),
      ].map((input) => input.valueAsNumber)
    ).toContain(0.32);
    const show = (name: string) =>
      act(() =>
        $propValuesByInstanceSelector.set(
          new Map([[key, new Map([["shader", name]])]])
        )
      );
    expect(container.textContent).not.toContain("Fragment");
    // Dialog defers onOpenChange to the next frame. Flush that state change
    // inside act before reading or interacting with the portal.
    const openDialog = (click: () => void | Promise<void>) =>
      act(async () => {
        await click();
        await new Promise(requestAnimationFrame);
      });
    const openParameters = async () => {
      expect(
        page.getByText("Parameters", { exact: true }).elements()
      ).toHaveLength(1);
      await openDialog(() =>
        page.getByRole("button", { name: "5 properties" }).click()
      );
      await expect
        .poll(() => document.querySelector('[role="dialog"]'))
        .toBeTruthy();
      const panel = document.querySelector<HTMLElement>('[role="dialog"]')!;
      expect(panel.querySelector(".cm-content")).toBeNull();
      expect(panel.textContent).not.toContain("Code");
      return panel;
    };
    await act(async () =>
      setPropOptions(selector.join(","), {
        parameterOverrides: {
          options: [],
          properties: {
            amount: {
              type: "number",
              control: "number",
              required: false,
              defaultValue: 1,
            },
            u_innerGlow: {
              type: "number",
              control: "number",
              required: false,
              defaultValue: 0.3,
            },
            "u_colors[0]": {
              type: "string",
              control: "color",
              required: false,
              defaultValue: "#ffffff",
            },
            "u_colors[1]": {
              type: "string",
              control: "color",
              required: false,
              defaultValue: "#123456",
            },
            u_image: {
              type: "string",
              control: "file",
              required: false,
              accept: "image/*",
              defaultValue: "",
            },
          },
        },
      })
    );
    const before = $props.get();
    let panel = await openParameters();
    const options = $instancePropOptions.get().get(selector.join(","));
    const effect = getShaderEffect("Gem Smoke")!;
    const { code } = await effect.load();
    await act(async () => {
      setPropOptions(
        selector.join(","),
        getShaderOptions(
          parseShader({
            code,
            builtIn: true,
            maxColorCount: effect.maxColorCount,
          })!
        )
      );
      const rows = new Map(before);
      for (const [id, field] of Object.entries({
        path: { type: "string[]", value: ["u_innerGlow"] as string[] },
        group: { type: "string", value: "nearest" },
        start: { type: "number", value: 0.29 },
        end: { type: "number", value: 1.25 },
      } as const)) {
        rows.set(id === "path" ? "override" : id, {
          id,
          instanceId: shader.id,
          name: "parameterOverrides-example-" + id,
          ...field,
        });
      }
      $props.set(rows);
    });
    await show("Gem Smoke");
    expect(panel.textContent).toContain("Start");
    expect(panel.textContent).toContain("End");
    const values = [
      ...panel.querySelectorAll<HTMLInputElement>('input[type="number"]'),
    ];
    expect(values.slice(0, 5).map((input) => input.valueAsNumber)).toEqual([
      80, 60, 55, 29, 125,
    ]);
    expect(values[4].max).toBe("");
    const controls = [
      ...panel.querySelectorAll<HTMLElement>(
        '[data-list-item], input[type="number"], [role="combobox"]'
      ),
    ];
    expect(controls.length).toBeGreaterThan(20);
    for (const [i, control] of controls.entries()) {
      const bounds = control.getBoundingClientRect();
      expect(bounds.top).toBeGreaterThanOrEqual(
        controls[i - 1]?.getBoundingClientRect().bottom ?? 0
      );
    }
    expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
    await act(async () => {
      setPropOptions(selector.join(","), options);
      $props.set(before);
    });
    const innerGlow = () =>
      panel.querySelectorAll<HTMLInputElement>('input[type="number"]')[1];
    const raw = innerGlow();
    show("Heatmap");
    expect(innerGlow()).toBe(raw);
    expect(innerGlow().value).toBe("30");
    expect(innerGlow().min).toBe("0");
    expect(innerGlow().max).toBe("");
    show("Inline");
    expect(innerGlow()).toBe(raw);
    expect(innerGlow().value).toBe("0.3");
    expect(innerGlow().min).toBe("");
    show("Swirl");
    expect(panel.textContent).toContain("Inner glow");
    expect(panel.textContent).toContain("Colors");
    expect(panel.textContent).toContain("Choose source");
    expect(panel.querySelector('[aria-label="Add property"]')).toBeNull();
    expect($props.get()).toBe(before);
    await openDialog(async () => {
      $assets.set(
        new Map([
          [
            "texture",
            {
              id: "texture",
              projectId: "project",
              type: "image",
              name: "texture.png",
              filename: "texture",
              format: "png",
              size: 10,
              meta: { width: 16, height: 16 },
              createdAt: "",
            },
          ],
        ])
      );
      await page.getByRole("button", { name: "Choose source" }).click();
    });
    await expect
      .poll(() =>
        document.querySelector("[data-asset-manager-thumbnail-button]")
      )
      .not.toBeNull();
    await act(async () => {
      document
        .querySelector<HTMLElement>("[data-asset-manager-thumbnail-button]")!
        .dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
        );
    });
    await expect
      .poll(() =>
        [...$props.get().values()].some(
          (prop) => prop.type === "asset" && prop.value === "texture"
        )
      )
      .toBe(true);
    await act(async () => {
      serverSyncStore.undo();
    });
    expect($props.get().size).toBe(before.size);
    const colorChange = async (value: string) => {
      await openDialog(() =>
        panel.querySelector<HTMLElement>('[data-id="u_colors[0]"]')!.click()
      );
      await expect
        .poll(() => document.querySelector("color-input"))
        .not.toBeNull();
      const color = document.querySelector("color-input")!;
      expectPickerOver(
        panel,
        color.closest<HTMLElement>("[data-floating-panel]")!
      );
      await act(async () => {
        color.dispatchEvent(new Event("open"));
        color.dispatchEvent(
          new CustomEvent("change", { detail: { value, colorspace: "srgb" } })
        );
      });
      const preview = [...($memoryProps.get().get(key)?.values() ?? [])];
      await act(async () => {
        document.dispatchEvent(new PointerEvent("pointerup"));
        color.dispatchEvent(new Event("close"));
      });
      await act(async () => userEvent.keyboard("{Escape}"));
      return preview;
    };
    const preview = await colorChange("#112233");
    const pathFor = (name: string) =>
      [...$props.get().values()].find(
        (prop) => prop.type === "string[]" && prop.value[0] === name
      );
    const first = pathFor("u_colors[0]")!;
    expect(first).toBeDefined();
    const [top, bottom] =
      panel.querySelectorAll<HTMLElement>("[data-list-item]");
    top.scrollIntoView({ block: "center" });
    const { x, y } = top.getBoundingClientRect();
    const destination = bottom.getBoundingClientRect();
    const point = {
      clientX: x + 12,
      clientY: destination.bottom - 2,
      bubbles: true,
    };
    await act(async () => {
      top.dispatchEvent(
        new PointerEvent("pointerdown", { ...point, clientY: y + 4 })
      );
      bottom.dispatchEvent(new PointerEvent("pointermove", point));
      await new Promise(requestAnimationFrame);
    });
    await act(async () => {
      bottom.dispatchEvent(new PointerEvent("pointerup", point));
      bottom.click();
    });
    expect(pathFor("u_colors[1]")?.id).toBe(first.id);
    await colorChange("#334455");
    expect.soft(pathFor("u_colors[1]")?.id).toBe(first.id);
    expect.soft(pathFor("u_colors[0]")?.id).not.toBe(first.id);
    expect
      .soft(preview)
      .toContainEqual(
        expect.objectContaining({ type: "string[]", value: ["u_colors[0]"] })
      );
    expect($memoryProps.get().get(key)?.size ?? 0).toBe(0);
    await act(async () => {
      $props.set(before);
    });
    const glow = panel.querySelectorAll<HTMLInputElement>(
      'input[type="number"]'
    )[1];
    expect(glow.value).toBe("0.3");
    await act(async () => {
      await userEvent.fill(glow, "0.75");
      glow.blur();
    });
    const glowPath = [...$props.get().values()].find(
      (prop) => prop.type === "string[]" && prop.value[0] === "u_innerGlow"
    );
    expect(glowPath).toBeDefined();
    expect(
      [...$props.get().values()].find(
        (prop) => prop.name === glowPath!.name.slice(0, -4) + "value"
      )?.value
    ).toBe(0.75);
    await act(async () => {
      serverSyncStore.undo();
    });
    expect($props.get().size).toBe(before.size);
    const input = () =>
      panel.querySelector<HTMLInputElement>('input[type="number"]')!;
    await act(async () =>
      panel.querySelector<HTMLElement>('[aria-label="Add"]')!.click()
    );
    const palette = pathFor("u_colors")!;
    expect(
      [...$props.get().values()].find(
        (prop) => prop.name === palette.name.slice(0, -4) + "value"
      )?.value
    ).toEqual(["#ffffff", "#123456", "#123456"]);
    await act(async () => serverSyncStore.undo());
    expect(pathFor("u_colors")).toBeUndefined();
    await act(async () => {
      await userEvent.fill(input(), "7");
      input().blur();
    });
    const savedRows = $props.get();
    const boundRoot: Prop = {
      id: "object",
      name: "parameterOverrides",
      type: "expression",
      instanceId: shader.id,
      value: '{"amount": 5,"stale":2}',
    };
    await act(async () => {
      $props.set(new Map(savedRows).set(boundRoot.id, boundRoot));
      $propValuesByInstanceSelector.set(
        new Map([
          [
            key,
            new Map<string, unknown>([
              ["shader", "Swirl"],
              ["parameterOverrides", { amount: 5, stale: 2 }],
            ]),
          ],
        ])
      );
    });
    await expect.poll(() => panel.textContent).toContain('"amount": 5');
    expect(panel.querySelector('[aria-label="Add property"]')).toBeNull();
    const unbind = async (target = panel) => {
      await openDialog(() =>
        target
          .querySelector<HTMLButtonElement>('button[data-variant="bound"]')!
          .click()
      );
      await expect
        .poll(() => document.querySelector('[aria-label="Reset binding"]'))
        .toBeTruthy();
      await act(async () =>
        document
          .querySelector<HTMLButtonElement>('[aria-label="Reset binding"]')!
          .click()
      );
    };
    await show("Inline");
    const stored = () =>
      [...$props.get().values()].find((prop) => prop.name === "parameters");
    expect($props.get().get(boundRoot.id)).toEqual(boundRoot);
    await act(async () => userEvent.keyboard("{Escape}"));
    await unbind(container);
    await expect.poll(() => $props.get().has(boundRoot.id)).toBe(false);
    expect(
      [...$props.get().values()].find(
        (prop) => prop.name === "parameterOverrides-example-value"
      )?.value
    ).toBe(7);
    expect($props.get().has(boundRoot.id)).toBe(false);
    await act(async () => {
      serverSyncStore.undo();
    });
    expect($props.get().get(boundRoot.id)).toEqual(boundRoot);
    await act(async () => {
      $props.set(savedRows);
    });
    await show("Swirl");
    await act(async () => select.click());
    await act(async () => page.getByRole("option", { name: "File" }).click());
    expect(
      [...$props.get().values()].find((prop) => prop.name === "shader")?.value
    ).toBe("File");
    await act(async () => {
      $props.set(
        new Map($props.get()).set("group", {
          id: "group",
          name: "group",
          instanceId: shader.id,
          type: "string",
          value: "nearest",
        })
      );
      $propValuesByInstanceSelector.set(
        new Map([
          [
            key,
            new Map([
              ["shader", "File"],
              ["group", "nearest"],
            ]),
          ],
        ])
      );
    });
    await expect.element(select).toHaveTextContent("File");
    const group = page.getByText("Nearest", { exact: true }).element();
    expect(group.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      select.element().getBoundingClientRect().top
    );
    expect(container.textContent).toContain("Source");
    expect(container.textContent).toContain("Parameters");
    expect(container.textContent).not.toContain("Fragment");
    const source: Prop = {
      id: "base",
      name: "parameters",
      instanceId: shader.id,
      type: "string",
      value: '{"amount":1,"vector":[1,2]}',
    };
    const previousOptions = $instancePropOptions.get().get(selector.join(","))!;
    await act(async () =>
      setPropOptions(selector.join(","), {
        ...previousOptions,
        parameters: { options: ["amount"] },
      })
    );
    panel = await openParameters();
    await act(async () => {
      await userEvent.fill(input(), "8");
      input().blur();
    });
    expect.soft(stored()?.value).toBe('{"amount":1}');
    await act(async () => userEvent.keyboard("{Escape}"));
    await act(async () => {
      serverSyncStore.undo();
      setPropOptions(selector.join(","), previousOptions);
    });
    await act(async () => {
      $props.set(new Map($props.get()).set(source.id, source));
    });
    panel = await openParameters();
    expect(input().value).toBe("7");
    expect($props.get().get(source.id)).toEqual(source);
    const row = [...$props.get().values()].find(
      (prop) => prop.name === "parameterOverrides-example-value"
    )!;
    const boundRow: Prop = {
      id: row.id,
      name: row.name,
      instanceId: shader.id,
      type: "expression",
      value: "9",
    };
    await act(async () => {
      $props.set(new Map($props.get()).set(row.id, boundRow));
      $propValuesByInstanceSelector.set(
        new Map([
          [
            key,
            new Map<string, unknown>([
              ["shader", "File"],
              [row.name, 9],
            ]),
          ],
        ])
      );
    });
    await expect.poll(() => input()?.value).toBe("9");
    expect($props.get().get(row.id)).toEqual(boundRow);
    expect($props.get().get(source.id)).toEqual(source);
    await act(async () => userEvent.keyboard("{Escape}"));
    for (const result of [source.value, null, "{bad"]) {
      await act(async () => {
        $props.set(
          new Map($props.get()).set(source.id, {
            id: source.id,
            name: source.name,
            instanceId: shader.id,
            type: "expression",
            value: JSON.stringify(result),
          })
        );
        $propValuesByInstanceSelector.set(
          new Map([
            [
              key,
              new Map<string, unknown>([
                ["shader", "File"],
                ["parameters", result],
                [row.name, 9],
              ]),
            ],
          ])
        );
      });
      await unbind(container);
      await expect
        .poll(() => $props.get().get(source.id))
        .toMatchObject({ ...source, value: result ?? "{}" });
      expect($props.get().get(row.id)).toEqual(boundRow);
    }
    const resetParameters = () =>
      act(() => {
        page
          .getByRole("button", { name: "Parameters", exact: true })
          .element()
          .dispatchEvent(
            new MouseEvent("click", { bubbles: true, altKey: true })
          );
      });
    resetParameters();
    expect(stored()).toBeUndefined();
    expect($props.get().get(row.id)).toEqual(boundRow);
    await show("Inline");
    await act(async () => {
      $props.set(new Map([[source.id, { ...source, value: "{bad" }]]));
    });
    resetParameters();
    expect(stored()).toBeUndefined();
    await act(async () => {
      $props.set(savedRows);
    });
    await show("Custom");
    await expect.element(select).toHaveTextContent("Inline");
    expect(container.textContent).not.toContain("Source");
    expect(page.getByText("Fragment", { exact: true }).element()).toBeVisible();
    expect(container.textContent).toContain("Parameters");
    await act(async () => select.click());
    expect(
      page.getByRole("option", { name: "Custom" }).elements()
    ).toHaveLength(0);
    await act(async () => userEvent.keyboard("{Escape}"));
    await show("File");
    await act(async () => select.click());
    await act(async () => page.getByRole("option", { name: "Inline" }).click());
    expect(
      [...$props.get().values()].find((prop) => prop.name === "shader")?.value
    ).toBe("Inline");
    const saved = [...$props.get().values()].find(
      (prop) => prop.name === "shader"
    )!;
    await act(async () => {
      $props.set(
        new Map($props.get()).set(saved.id, {
          id: saved.id,
          name: "shader",
          instanceId: shader.id,
          type: "expression",
          value: '"Custom"',
        })
      );
    });
    await show("Custom");
    const bound = container.querySelector<HTMLButtonElement>(
      'button[data-variant="bound"]'
    )!;
    await expect.element(select).toHaveTextContent("Inline");
    await openDialog(() => bound.click());
    await expect
      .poll(() => document.querySelector('[role="dialog"]'))
      .not.toBeNull();
    const reset = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Reset binding"]'
    )!;
    expect(reset).not.toBeNull();
    expect(bound.querySelector('[data-variant="error"]')).toBeNull();
    expect($props.get().get(saved.id)?.value).toBe('"Custom"');
    await act(async () => reset.click());
    await expect
      .poll(() => $props.get().get(saved.id))
      .toMatchObject({ type: "string", value: "Inline" });
    const help =
      componentMetas.get("Shader")!.props!.parameterOverrides.description;
    expect(help).toBeTruthy();
    await act(async () =>
      page.getByRole("button", { name: "Parameters", exact: true }).hover()
    );
    await expect
      .poll(() => document.querySelector('[role="tooltip"]')?.textContent)
      .toContain(help);
  } finally {
    act(() => root.unmount());
    container.remove();
    selectInstance(undefined);
    $memoryProps.set(previews);
    $assets.set(shaderAssets);
    setPropOptions(selector.join(","), undefined);
    $propValuesByInstanceSelector.set(values);
    $registeredComponentMetas.set(metas);
    $authPermit.set(permit);
    $props.set(props);
    $instances.set(instances);
    $pages.set(pages);
    $selectedPageId.set(selectedPageId);
  }
});

test("expands long text properties across the panel and returns short values to the column", async () => {
  const container = document.createElement("div");
  container.style.width = "216px";
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <TooltipProvider>
          {renderControl({
            instanceId: "image",
            propName: "alt",
            prop: undefined,
            meta: componentMetas.get("Image")!.props!.alt,
            computedValue: "Short",
            onChange: () => {},
          })}
        </TooltipProvider>
      )
    );
    await document.fonts.ready;
    const textarea = container.querySelector("textarea")!;
    expect(textarea.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      container.getBoundingClientRect().left + 80
    );
    const probe = document.createElement("span");
    const font = getComputedStyle(textarea);
    Object.assign(probe.style, {
      position: "absolute",
      visibility: "hidden",
      whiteSpace: "pre",
      fontFamily: font.fontFamily,
      fontSize: font.fontSize,
      fontWeight: font.fontWeight,
      letterSpacing: font.letterSpacing,
    });
    probe.textContent = "WWWWWWWWWWWW";
    document.body.appendChild(probe);
    container.style.width = `${probe.getBoundingClientRect().width + 99}px`;
    probe.remove();
    await act(async () => userEvent.fill(textarea, "WWWWWWWWWWWW"));
    expect(textarea.getBoundingClientRect().left).toBeLessThanOrEqual(
      container.getBoundingClientRect().left + 1
    );
    container.style.width = "216px";
    await act(async () =>
      userEvent.fill(
        textarea,
        "A meaningful description of the image that takes several lines to read."
      )
    );
    expect(textarea.getBoundingClientRect().left).toBeLessThanOrEqual(
      container.getBoundingClientRect().left + 1
    );
    expect(textarea.getBoundingClientRect().width).toBeGreaterThan(
      container.clientWidth - 3
    );
    await act(async () => userEvent.fill(textarea, "Short"));
    expect(textarea.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      container.getBoundingClientRect().left + 80
    );
    await act(async () => userEvent.fill(textarea, "uninterrupted".repeat(10)));
    expect(textarea.getBoundingClientRect().left).toBeLessThanOrEqual(
      container.getBoundingClientRect().left + 1
    );
    await act(async () => userEvent.fill(textarea, "line\n".repeat(12)));
    expect(container.getBoundingClientRect().height).toBeLessThan(100);
    container.style.width = "96px";
    expect(container.scrollWidth).toBe(container.clientWidth);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

test("keeps compact property controls on one row and truncates long labels", async () => {
  const container = document.createElement("div");
  container.style.width = "216px";
  document.body.appendChild(container);
  const root = createRoot(container);
  const assets = $assets.get();
  const filename = "unbroken".repeat(12);
  const longValue = "A particularly long selection that must stay on one line";
  const image = componentMetas.get("Image")!.props!;
  const lottie = componentMetas.get("Lottie")!.props!;
  const field = (propName: string, meta: PropMeta, computedValue?: string) =>
    renderControl({
      instanceId: "player",
      propName,
      meta,
      prop:
        propName === "src"
          ? {
              id: "src",
              instanceId: "player",
              name: "src",
              type: "asset",
              value: "image",
            }
          : undefined,
      computedValue,
      onChange: () => {},
    });
  const render = async (value: string) => {
    await act(async () =>
      root.render(
        <TooltipProvider>
          <PlayerControl
            component="Rive"
            name="group"
            instanceId="player"
            values={new Map()}
          />
          {field(
            "fit",
            {
              type: "string",
              control: "select",
              required: false,
              options: ["contain", longValue],
            },
            value
          )}
          {field("startFrame", lottie.startFrame)}
          {field("src", image.src)}
          {field("direction", lottie.direction)}
          {field("optimize", image.optimize)}
          <div data-medium-label>
            {field(
              "stateMachine",
              {
                type: "string",
                control: "select",
                required: false,
                options: ["State Machine 1"],
              },
              "State Machine 1"
            )}
          </div>
          <div data-long-label>
            {field("animationTimelineSelection", lottie.fit, "contain")}
          </div>
        </TooltipProvider>
      )
    );
    await document.fonts.ready;
  };
  try {
    $assets.set(
      new Map([
        [
          "image",
          {
            id: "image",
            projectId: "project",
            type: "image",
            name: "image.svg",
            filename,
            format: "svg",
            size: 100,
            meta: { width: 100, height: 100 },
            createdAt: "",
          },
        ],
      ])
    );
    await render("contain");
    const [group, select] =
      container.querySelectorAll<HTMLElement>('[role="combobox"]');
    const [number, url] = container.querySelectorAll<HTMLElement>(
      "[data-input-field-input]"
    );
    const asset = [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.includes(filename)
    )!;
    const radio = container.querySelector<HTMLElement>('[role="radio"]')!;
    const toggle = container.querySelector<HTMLElement>('[role="switch"]')!;
    const panel = container.getBoundingClientRect();
    const before = select.getBoundingClientRect();
    for (const control of [
      group,
      select,
      number.parentElement!,
      url.parentElement!,
      asset,
      radio,
    ]) {
      expect(control.getBoundingClientRect().left).toBe(panel.left + 88);
    }
    for (const control of [group, select, asset, toggle]) {
      expect(control.getBoundingClientRect().right).toBe(panel.right);
    }
    const direction = container.querySelector('[role="radiogroup"]')!;
    const label = document.getElementById(
      direction.getAttribute("aria-labelledby")!
    )!;
    expect(radio.getBoundingClientRect().top).toBeCloseTo(
      label.getBoundingClientRect().top,
      -1
    );
    const [longLabel, longSelect] = container.querySelectorAll(
      "[data-long-label] button"
    );
    expect(longSelect.getBoundingClientRect().top).toBeCloseTo(
      longLabel.getBoundingClientRect().top,
      -1
    );
    expect(getComputedStyle(longLabel).textOverflow).toBe("ellipsis");
    expect(longLabel.scrollWidth).toBeGreaterThan(longLabel.clientWidth);
    const medium = container.querySelector("[data-medium-label]")!;
    const mediumLabel = medium.querySelector("button")!;
    const mediumSelect = medium.querySelector('[role="combobox"]')!;
    expect(mediumSelect.getBoundingClientRect().top).toBeLessThan(
      mediumLabel.getBoundingClientRect().bottom
    );
    expect(mediumSelect.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      mediumLabel.getBoundingClientRect().right
    );
    expect(mediumSelect.getBoundingClientRect().right).toBe(panel.right);

    await render(longValue);
    expect(select.textContent).toBe(longValue);
    expect(select.getBoundingClientRect().toJSON()).toEqual(before.toJSON());
    for (const width of [216, 140, 96]) {
      container.style.width = `${width}px`;
      expect(container.scrollWidth).toBe(container.clientWidth);
      expect(mediumSelect.getBoundingClientRect().top).toBeCloseTo(
        mediumLabel.getBoundingClientRect().top,
        -1
      );
      for (const control of [select, asset]) {
        const text = control.querySelector("span")!;
        expect(getComputedStyle(text).textOverflow).toBe("ellipsis");
        expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
        const chevron = control.querySelector("svg")!.getBoundingClientRect();
        expect(chevron.width).toBeGreaterThan(0);
        expect(chevron.right).toBeLessThanOrEqual(
          control.getBoundingClientRect().right
        );
      }
    }
    for (const control of [url.parentElement!, asset]) {
      expect(control.getBoundingClientRect().width).toBe(container.clientWidth);
    }
  } finally {
    act(() => root.unmount());
    container.remove();
    $assets.set(assets);
  }
});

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
    const alt = findLabel("Alt");
    expect(source).toBeDefined();
    expect(alt).toBeDefined();
    expect(
      source!.compareDocumentPosition(alt!) & Node.DOCUMENT_POSITION_FOLLOWING
    ).not.toBe(0);
    for (const name of ["Group", "Animation", "Timeline"]) {
      const label = findLabel(name);
      expect(label).toBeDefined();
      expect(
        alt!.compareDocumentPosition(label!) & Node.DOCUMENT_POSITION_FOLLOWING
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

const setModelOptions = (selector: string, options: PropOptions) =>
  setPropOptions(selector, {
    ...options,
    modelProperties: { options: [], properties: getModelProperties(options) },
  });

test("adds, connects and removes Rive properties independently", async () => {
  const container = document.createElement("div");
  container.dataset.floatingPanelContainer = "";
  container.style.cssText =
    "margin-left: 80px; width: 240px; height: 75vh; overflow: auto";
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
  const longName = "veryLongPropertyNameThatShouldBeTruncatedInsideThePanel";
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
    setModelOptions(selector.join(","), {
      number: {
        options: [
          "apple/stockChange",
          "tesla/stockChange",
          "rootNumber",
          `${longName}/stockChange`,
        ],
      },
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
    const openProperties = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "0 properties"
    );
    expect(openProperties).toBeDefined();
    await act(async () => userEvent.click(openProperties!));
    await expect
      .poll(() => document.querySelector('[role="dialog"]'))
      .toBeTruthy();
    const panel = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(panel).toBeTruthy();
    expectPickerOver(container, panel);
    expect(panel.textContent).toContain("No properties added.");
    const choose = async (label: string, value: string, target = panel) => {
      const field = [
        ...target.querySelectorAll<HTMLElement>('[role="combobox"]'),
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
    const add = async (target: HTMLElement, name: string) => {
      const trigger = target.querySelector<HTMLButtonElement>(
        'button[aria-label="Add property"]'
      );
      expect(trigger).toBeTruthy();
      await act(async () => userEvent.click(trigger!));
      const item = [
        ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
      ].find((item) => item.textContent?.trim() === name);
      expect(item).toBeTruthy();
      await act(async () => userEvent.click(item!));
    };
    await add(panel, "apple");
    expect(panel.textContent).not.toContain("No properties added.");
    await act(async () =>
      userEvent.click(panel.querySelector('button[aria-label="Remove"]')!)
    );
    expect(panel.textContent).toContain("No properties added.");
    await add(panel, "apple");
    const nested = [...panel.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "0 properties"
    );
    expect(nested).toBeTruthy();
    await document.fonts.ready;
    const appleLabel = panel.querySelector<HTMLElement>('[title="apple"]')!;
    expect(nested!.getBoundingClientRect().top).toBeCloseTo(
      appleLabel.getBoundingClientRect().top,
      -1
    );
    expect(panel.querySelector('button[aria-label="Remove"] svg')).toBeTruthy();
    const appleRemove = panel.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove"]'
    )!;
    expect(
      document.getElementById(
        appleRemove.getAttribute("aria-describedby") ?? ""
      )?.textContent
    ).toBe("apple");
    expect(
      document.getElementById(nested!.getAttribute("aria-describedby") ?? "")
        ?.textContent
    ).toBe("apple");
    await add(panel, longName);
    const longLabel = [...panel.querySelectorAll<HTMLElement>("[title]")].find(
      (item) => item.title === longName
    )!;
    let longRow = longLabel.parentElement!;
    while (!longRow.querySelector('button[aria-label="Remove"]')) {
      longRow = longRow.parentElement!;
    }
    const longCount = [...longRow.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "0 properties"
    )!;
    expect(nested!.getBoundingClientRect().right).toBeCloseTo(
      longCount.getBoundingClientRect().right,
      0
    );
    expect(longCount.getBoundingClientRect().top).toBeCloseTo(
      longLabel.getBoundingClientRect().top,
      -1
    );
    expect(getComputedStyle(longLabel).textOverflow).toBe("ellipsis");
    expect(longLabel.scrollWidth).toBeGreaterThan(longLabel.clientWidth);
    const removeLong = longRow.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove"]'
    )!;
    expect(longCount.getBoundingClientRect().right).toBeLessThanOrEqual(
      removeLong.getBoundingClientRect().left
    );
    expect(removeLong.getBoundingClientRect().right).toBeLessThanOrEqual(
      panel.getBoundingClientRect().right
    );
    await act(async () => userEvent.click(removeLong));
    await act(async () => userEvent.click(nested!));
    await expect
      .poll(() => document.querySelectorAll('[role="dialog"]').length)
      .toBe(2);
    const child = document.querySelectorAll<HTMLElement>('[role="dialog"]')[1];
    expectPickerOver(panel, child);
    expect(child.textContent).toContain("No properties added.");
    await add(child, "stockChange");
    expect(child.textContent).not.toContain("No properties added.");
    expect(nested?.textContent).toContain("1 property");
    await act(async () => userEvent.keyboard("{Escape}"));
    await expect
      .poll(() => document.querySelectorAll('[role="dialog"]').length)
      .toBe(1);
    await add(panel, "rootNumber");
    expect(openProperties?.textContent).toContain("2 properties");
    const labels = [...container.querySelectorAll<HTMLButtonElement>("button")];
    const modelLabel = labels.find(
      (button) => button.textContent?.trim() === "Model properties"
    )!;
    const groupLabel = labels.find(
      (button) => button.textContent?.trim() === "Group"
    )!;
    expect(modelLabel.getBoundingClientRect().left).toBeCloseTo(
      groupLabel.getBoundingClientRect().left,
      0
    );
    expect(openProperties!.getBoundingClientRect().top).toBeCloseTo(
      modelLabel.getBoundingClientRect().top,
      -1
    );
    const panelLeft = container.getBoundingClientRect().left;
    const inset = groupLabel.getBoundingClientRect().left - panelLeft;
    expect(openProperties!.getBoundingClientRect().right).toBeCloseTo(
      panelLeft + container.clientWidth - inset,
      0
    );
    container.style.width = "160px";
    expect(openProperties!.getBoundingClientRect().top).toBeCloseTo(
      modelLabel.getBoundingClientRect().top,
      -1
    );
    expect(getComputedStyle(modelLabel).textOverflow).toBe("ellipsis");
    expect(modelLabel.scrollWidth).toBeGreaterThan(modelLabel.clientWidth);
    expect(modelLabel.getBoundingClientRect().right).toBeLessThanOrEqual(
      openProperties!.getBoundingClientRect().left
    );
    expect(openProperties!.getBoundingClientRect().right).toBeCloseTo(
      panelLeft + container.clientWidth - inset,
      0
    );
    container.style.width = "240px";
    const rows = () =>
      [...$props.get().values()].filter((prop) => prop.instanceId === "rive");
    expect(rows()[0].name).toMatch(/^modelProperties-.*-path$/);
    expect(rows().find((prop) => prop.name.endsWith("-object"))?.value).toBe(
      true
    );
    expect(rows()[2].value).toEqual(["apple", "stockChange"]);
    const removeNested = panel.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove"]'
    );
    await act(async () => userEvent.click(removeNested!));
    expect(rows().map((prop) => prop.value)).toEqual([["rootNumber"]]);
    expect(openProperties?.textContent).toContain("1 property");
    await choose("None", "Cards");
    await choose("Fade", "Rotate");
    expect(rows().find((prop) => prop.name.endsWith("-animation"))?.value).toBe(
      "Rotate"
    );
    expect(panel.textContent).toContain("Start");
    expect(panel.textContent).toContain("End");
    await add(panel, "enabled");
    await choose("None", "Cards");
    const start = panel.querySelector<HTMLInputElement>(
      'input[aria-label="Start"]'
    );
    expect(start).toBeTruthy();
    await act(async () => userEvent.fill(start!, "50%"));
    await act(async () => userEvent.keyboard("{Enter}"));
    await expect
      .poll(() => rows().find((prop) => prop.name.endsWith("-start"))?.value)
      .toBe(0.5);
    const remove = panel.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove"]'
    );
    await act(async () => userEvent.click(remove!));
    expect(rows().map((prop) => prop.value)).toEqual([
      ["enabled"],
      "outer",
      "Fade",
      0.5,
    ]);
    await add(panel, "rootColor");
    expect(panel.querySelectorAll("color-input")).toHaveLength(1);
    await choose("None", "Cards");
    const colors = panel.querySelectorAll("color-input");
    expect(colors).toHaveLength(2);
    const instanceKey = getInstanceKey(selector);
    const colorName = rows().find(
      (prop) => Array.isArray(prop.value) && prop.value[0] === "rootColor"
    )!.name;
    const endName =
      getPropRowField(colorName, "modelProperties")!.prefix + "end";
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
    expect(panel.querySelector('[role="alert"]')).toBeNull();
    act(() =>
      setModelOptions(selector.join(","), {
        riveBoolean: { options: ["enabled"] },
      })
    );
    expect(panel.textContent).toContain("rootColor");
    expect(panel.querySelector('[role="alert"]')?.textContent).toBe(
      "This property is not available in the selected file."
    );
    expect(panel.querySelectorAll("color-input")).toHaveLength(0);
    act(() =>
      setModelOptions(selector.join(","), {
        riveBoolean: { options: ["enabled"] },
        riveColor: { options: ["rootColor"] },
      })
    );
    expect(panel.querySelector('[role="alert"]')).toBeNull();
    expect(panel.querySelectorAll("color-input")).toHaveLength(2);
    expect(preview()).toBeUndefined();
    expect(saved()).toBe("#0070ff");

    // Legacy state-machine inputs can share names with model properties.
    await act(async () => userEvent.keyboard("{Escape}"));
    act(() =>
      setModelOptions(selector.join(","), {
        riveBoolean: { options: ["enabled"] },
        stateMachineTrigger: { options: ["fire"] },
        stateMachineInputs: {
          options: [],
          properties: {
            enabled: { type: "boolean", control: "boolean", required: false },
            fire: { type: "boolean", control: "boolean", required: false },
          },
        },
      })
    );
    expect(container.textContent).toContain("State machine inputs");
    const inputButton = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "0 properties"
    )!;
    expect(inputButton).toBeTruthy();
    await act(async () => userEvent.click(inputButton));
    await expect
      .poll(() => document.querySelector('[role="dialog"]'))
      .toBeTruthy();
    const inputPanel = document.querySelector<HTMLElement>('[role="dialog"]')!;
    await add(inputPanel, "enabled");
    await add(inputPanel, "fire");
    expect(inputPanel.querySelectorAll('[role="combobox"]').length).toBe(2);
    await choose("None", "Cards", inputPanel);
    expect(inputPanel.textContent).toContain("Start");
    expect(
      rows()
        .filter(
          (prop) =>
            prop.name.startsWith("stateMachineInputs-") &&
            prop.name.endsWith("-path")
        )
        .map((prop) => prop.value)
    ).toEqual([["enabled"], ["fire"]]);
    expect(
      rows().some(
        (prop) =>
          prop.name.startsWith("modelProperties-") &&
          Array.isArray(prop.value) &&
          prop.value[0] === "enabled"
      )
    ).toBe(true);
    await act(async () => userEvent.keyboard("{Escape}"));
    const rendererLabel = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "Renderer"
    )!;
    expect(rendererLabel).toBeTruthy();
    await act(async () => userEvent.hover(rendererLabel));
    await expect
      .poll(() => document.querySelector('[role="tooltip"]')?.textContent)
      .toContain("1.4 MB");
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain(
      "1.7 MB"
    );
    await choose("Canvas", "WebGL2", container);
    expect(rows().find((prop) => prop.name === "renderer")?.value).toBe(
      "WebGL2"
    );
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
}, 30_000);

test("warns about a missing Lottie input only after file options load", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const instances = $instances.get();
  const props = $props.get();
  const metas = $registeredComponentMetas.get();
  const permit = $authPermit.get();
  const player: Instance = {
    id: "lottie",
    type: "instance",
    component: "Lottie",
    children: [],
  };
  try {
    $instances.set(new Map([[player.id, player]]));
    $props.set(
      new Map([
        [
          "input-path",
          {
            id: "input-path",
            instanceId: player.id,
            name: "inputs-example-path",
            type: "string[]",
            value: ["enabled"],
          },
        ],
      ])
    );
    $registeredComponentMetas.set(componentMetas);
    $authPermit.set("build");
    selectInstance([player.id]);
    await act(async () =>
      root.render(
        <TooltipProvider>
          <PropsSectionContainer
            selectedInstance={player}
            selectedInstanceKey={getInstanceKey([player.id])}
          />
        </TooltipProvider>
      )
    );
    const button = [...container.querySelectorAll("button")].find(
      (item) => item.textContent?.trim() === "1 property"
    )!;
    await act(async () => userEvent.click(button));
    await expect
      .poll(() => document.querySelector('[role="dialog"]'))
      .toBeTruthy();
    const panel = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(panel.querySelector('[role="alert"]')).toBeNull();
    act(() =>
      setPropOptions(player.id, { inputs: { options: [], properties: {} } })
    );
    expect(panel.querySelector('[role="alert"]')?.textContent).toBe(
      "This property is not available in the selected file."
    );
    act(() =>
      setPropOptions(player.id, {
        inputs: {
          options: [],
          properties: {
            enabled: { type: "boolean", control: "boolean", required: false },
          },
        },
      })
    );
    expect(panel.querySelector('[role="alert"]')).toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
    setPropOptions(player.id, undefined);
    selectInstance(undefined);
    $registeredComponentMetas.set(metas);
    $authPermit.set(permit);
    $props.set(props);
    $instances.set(instances);
  }
});

test("does not mark a Rive property as missing when a legacy number uses it", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const instances = $instances.get();
  const props = $props.get();
  const metas = $registeredComponentMetas.get();
  const permit = $authPermit.get();
  const values = $propValuesByInstanceSelector.get();
  const player: Instance = {
    id: "rive",
    type: "instance",
    component: "Rive",
    children: [],
  };
  try {
    $instances.set(new Map([[player.id, player]]));
    const fields: Prop[] = [
      {
        id: "legacy-number",
        instanceId: player.id,
        name: "number",
        type: "string",
        value: "stock/price",
      },
      {
        id: "property-path",
        instanceId: player.id,
        name: "modelProperties-example-path",
        type: "string[]",
        value: ["stock", "price"],
      },
    ];
    $props.set(new Map(fields.map((field) => [field.id, field])));
    $registeredComponentMetas.set(componentMetas);
    $authPermit.set("build");
    selectInstance([player.id]);
    setPropOptions(player.id, {
      number: { options: ["stock/price"] },
      modelProperties: { options: [], properties: {} },
    });
    await act(async () =>
      root.render(
        <TooltipProvider>
          <PropsSectionContainer
            selectedInstance={player}
            selectedInstanceKey={getInstanceKey([player.id])}
          />
        </TooltipProvider>
      )
    );
    act(() =>
      $propValuesByInstanceSelector.set(
        new Map([
          [getInstanceKey([player.id]), new Map([["number", "stock/price"]])],
        ])
      )
    );
    const button = [...container.querySelectorAll("button")].find(
      (item) => item.textContent?.trim() === "1 property"
    )!;
    await act(async () => userEvent.click(button));
    await expect
      .poll(() => document.querySelector('[role="dialog"]'))
      .toBeTruthy();
    expect(document.querySelector('[role="dialog"] [role="alert"]')).toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
    setPropOptions(player.id, undefined);
    selectInstance(undefined);
    $registeredComponentMetas.set(metas);
    $authPermit.set(permit);
    $props.set(props);
    $instances.set(instances);
    $propValuesByInstanceSelector.set(values);
  }
});

test("shows only the writable Rive field in Content mode", async () => {
  const container = document.createElement("div");
  container.style.width = "240px";
  document.body.appendChild(container);
  const root = createRoot(container);
  const selector = ["rive", "block"];
  const key = getInstanceKey(selector);
  const longName =
    "teslaVeryLongPropertyNameThatShouldBeTruncatedInsideThePanel";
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
        type: "string[]",
        name: "modelProperties-a-path",
        value: ["apple", "title"],
      },
      {
        id: "value",
        instanceId: "rive",
        type: "expression",
        name: "modelProperties-a-value",
        value: encodeDataSourceVariable("doc") + ".frontmatter.title",
        mode: "readwrite",
      },
      {
        id: "second-name",
        instanceId: "rive",
        type: "string[]",
        name: "modelProperties-c-path",
        value: [longName, "title"],
      },
      {
        id: "second-value",
        instanceId: "rive",
        type: "expression",
        name: "modelProperties-c-value",
        value: encodeDataSourceVariable("doc") + ".frontmatter.title",
        mode: "readwrite",
      },
      {
        id: "hidden",
        instanceId: "rive",
        type: "string[]",
        name: "modelProperties-b-path",
        value: ["subtitle"],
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
    setModelOptions(selector.join(","), {
      riveString: {
        options: ["apple/title", `${longName}/title`, "subtitle", "other"],
      },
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
            new Map<string, unknown>([
              ["modelProperties-a-path", ["apple", "title"]],
              ["modelProperties-a-value", "Title"],
              ["modelProperties-c-path", [longName, "title"]],
              ["modelProperties-c-value", "Title"],
              ["modelProperties-b-path", ["subtitle"]],
            ]),
          ],
        ])
      )
    );
    expect(container.querySelector("textarea")?.value).toBe("Title");
    expect(container.querySelector("textarea")).not.toBeDisabled();
    expect(container.textContent).toContain("apple");
    expect(container.textContent).toContain(longName);
    const longLabel = [
      ...container.querySelectorAll<HTMLElement>("[title]"),
    ].find((item) => item.title === longName)!;
    expect(getComputedStyle(longLabel).textOverflow).toBe("ellipsis");
    expect(longLabel.scrollWidth).toBeGreaterThan(longLabel.clientWidth);
    expect(
      container.querySelector(
        '[aria-label="Remove"], [aria-label="Add property"]'
      )
    ).toBeNull();
    for (const label of ["Group", "Animation", "subtitle"]) {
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

test("opens each level of a static object control and edits only the chosen leaf", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const instances = $instances.get();
  const pages = $pages.get();
  const props = $props.get();
  const sources = $dataSources.get();
  const page = $selectedPageId.get();
  const metas = $registeredComponentMetas.get();
  const permit = $authPermit.get();
  const instance: Instance = {
    id: "data-options",
    component: "Box",
    type: "instance",
    children: [],
  };
  const selector = [instance.id];
  const object = (properties: Record<string, PropMeta>) =>
    ({
      type: "object",
      control: "object",
      required: false,
      properties,
    }) as const;
  try {
    $registeredComponentMetas.set(
      new Map(componentMetas).set("Box", {
        props: {
          data: object({}),
          "data-options-scalar-value": {
            type: "string",
            control: "text",
            required: false,
            label: "Separate",
          },
          "data-options": object({
            "a/b": object({
              "a.b": object({
                ["__proto__"]: {
                  type: "string",
                  control: "text",
                  required: false,
                },
              }),
            }),
          }),
        },
      })
    );
    $pages.set(
      createDefaultPages({ rootInstanceId: instance.id, homePageId: "home" })
    );
    $selectedPageId.set("home");
    $authPermit.set("build");
    $instances.set(new Map([[instance.id, instance]]));
    const path: Prop = {
      id: "path",
      instanceId: instance.id,
      name: "data-options-a-path",
      type: "string[]",
      value: ["a/b", "a.b", "__proto__"],
    };
    $props.set(new Map());
    selectInstance(selector);
    await act(async () =>
      root.render(
        <TooltipProvider>
          <PropsSectionContainer
            selectedInstance={instance}
            selectedInstanceKey={getInstanceKey(selector)}
          />
        </TooltipProvider>
      )
    );
    expect(container.textContent).not.toContain("0 properties");
    const add = [
      ...container.querySelectorAll<HTMLButtonElement>(
        '[data-button-color="ghost"]'
      ),
    ].findLast((button) => button.checkVisibility());
    await act(async () => userEvent.click(add!));
    const inputPicker = container.querySelector<HTMLInputElement>(
      'input[placeholder="Select or create"]'
    )!;
    await act(async () => userEvent.fill(inputPicker, "data-options"));
    const item = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find((item) => item.textContent?.trim() === "data-options");
    expect(item).toBeTruthy();
    await act(async () => userEvent.click(item!));
    expect(container.textContent).toContain("0 properties");
    expect([...$props.get().values()].map((prop) => prop.value)).toEqual([[]]);
    const scalar: Prop = {
      id: "scalar",
      instanceId: instance.id,
      name: "data-options-scalar-value",
      type: "string",
      value: "Independent",
    };
    const sibling: Prop = {
      ...path,
      id: "other",
      name: "data-sibling-path",
      value: ["key"],
    };
    act(() =>
      $props.set(
        new Map($props.get())
          .set(path.id, path)
          .set(sibling.id, sibling)
          .set(scalar.id, scalar)
      )
    );
    const label = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "data-options"
    );
    expect(label).toBeTruthy();
    act(() => {
      label!.dispatchEvent(
        new MouseEvent("click", { bubbles: true, altKey: true })
      );
    });
    expect([...$props.get().values()]).toEqual([sibling, scalar]);
    const collision: Prop = {
      ...path,
      id: "conflict",
      name: "data-options-scalar-path",
    };
    act(() =>
      $props.set(
        new Map<string, Prop>([
          [collision.id, collision],
          [scalar.id, scalar],
        ])
      )
    );
    expect(container.textContent).not.toContain(collision.name);
    const openLeaf = async () => {
      let panel: HTMLElement = container;
      for (let depth = 1; depth <= 3; depth++) {
        const trigger = [...panel.querySelectorAll("button")].find(
          (button) => button.textContent?.trim() === "1 property"
        );
        expect(trigger).toBeTruthy();
        await act(async () => userEvent.click(trigger!));
        await expect
          .poll(() => document.querySelectorAll('[role="dialog"]').length)
          .toBe(depth);
        panel =
          document.querySelectorAll<HTMLElement>('[role="dialog"]')[depth - 1];
      }
      return panel;
    };
    let panel = await openLeaf();
    expect(panel.textContent).toContain("__proto__");
    expect(panel.querySelector("textarea")).toBeNull();
    const remove = panel.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove"]'
    );
    await act(async () => userEvent.click(remove!));
    expect([...$props.get().values()]).toEqual([scalar]);
    act(() => $props.set(new Map([[path.id, path]])));
    panel = await openLeaf();
    expect(panel.querySelector('[aria-label="Add property"]')).toBeDisabled();
    const input = panel.querySelector("textarea")!;
    await act(async () => userEvent.fill(input, "Apple"));
    await act(async () => userEvent.keyboard("{Tab}"));
    await expect
      .poll(
        () =>
          [...$props.get().values()].find(
            (prop) => prop.name === "data-options-a-value"
          )?.value
      )
      .toBe("Apple");
    expect($props.get().get(path.id)).toEqual(path);
    await act(async () => {
      $dataSources.set(
        new Map([
          [
            "source",
            {
              type: "variable",
              id: "source",
              name: "data",
              scopeInstanceId: instance.id,
              value: { type: "json", value: { name: "From binding" } },
            },
          ],
        ])
      );
      $props.set(
        new Map([
          [
            "root",
            {
              id: "root",
              instanceId: instance.id,
              name: "data-options",
              type: "expression",
              value: encodeDataSourceVariable("source"),
            },
          ],
        ])
      );
    });
    await expect
      .poll(() => document.querySelectorAll('[role="dialog"]').length)
      .toBe(1);
    const preview = document.querySelector<HTMLElement>('[role="dialog"]')!;
    await expect.poll(() => preview.textContent).toContain("From binding");
    expect(
      preview.querySelector(
        '[aria-label="Add property"],textarea,[contenteditable="true"]'
      )
    ).toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
    selectInstance(undefined);
    $registeredComponentMetas.set(metas);
    $authPermit.set(permit);
    $props.set(props);
    $instances.set(instances);
    $pages.set(pages);
    $dataSources.set(sources);
    $selectedPageId.set(page);
  }
});
