import "@webstudio-is/design-system/global.css";
import { getModelProperties } from "@webstudio-is/sdk-components-react/rive-options";
import {
  getShaderEffect,
  getShaderOptions,
  parseShader,
} from "@webstudio-is/sdk-components-react/shader-options";
import type { PropOptions } from "@webstudio-is/react-sdk/runtime";
import { getPropRowField, projectObjectProps } from "@webstudio-is/sdk/runtime";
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
import { expect, test, vi } from "vitest";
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
import { renderControl } from "../../controls/combined";
import { executeRuntimeMutation } from "~/shared/instance-utils/data";
import { PropsSectionContainer } from "../props-section";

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

const expectSameRow = (label: Element, control: Element) => {
  const name = label.getBoundingClientRect();
  const field = control.getBoundingClientRect();
  expect(name.right).toBeLessThanOrEqual(field.left);
  expect(Math.abs(name.top - field.top)).toBeLessThan(12);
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
    const originalProps = $props.get();
    act(() =>
      $props.set(
        new Map(originalProps).set("override-value", {
          id: "override-value",
          instanceId: shader.id,
          name: "parameterOverrides-example-value",
          type: "number",
          value: 9,
        })
      )
    );
    const parametersLabel = page.getByRole("button", {
      name: "Parameters",
      exact: true,
    });
    await act(async () => parametersLabel.click());
    await act(async () =>
      page.getByRole("button", { name: "Reset value" }).first().click()
    );
    expect($props.get().has("override")).toBe(false);
    expect($props.get().has("override-value")).toBe(false);
    act(() => $props.set(originalProps));
    const before = $props.get();
    let panel = await openParameters();
    // A previously nested field may now be a scalar. Its saved branch must remain removable.
    act(() =>
      $props.set(
        new Map(before).set("nested", {
          id: "nested",
          instanceId: shader.id,
          name: "parameterOverrides-nested-path",
          type: "string[]",
          value: ["amount", "child"],
        })
      )
    );
    const removeBranch = [
      ...panel.querySelectorAll('[aria-label="Remove"]'),
    ].find(
      (button) =>
        document.getElementById(button.getAttribute("aria-describedby") ?? "")
          ?.textContent === "Amount"
    );
    expect(removeBranch).toBeDefined();
    await act(async () => userEvent.click(removeBranch!));
    expect($props.get().has("nested")).toBe(false);
    act(() => $props.set(before));
    const options = $instancePropOptions.get().get(selector.join(","));
    const effect = getShaderEffect("Gem Smoke")!;
    const { code } = await effect.load();
    await act(async () => {
      const presetOptions = getShaderOptions(
        parseShader({
          code,
          builtIn: true,
          maxColorCount: effect.maxColorCount,
        })!
      );
      presetOptions.parameterOverrides.properties!.u_colorBack.description =
        "Background color of the shader";
      setPropOptions(selector.join(","), presetOptions);
      const rows = new Map(before);
      rows.set("override", {
        id: "override",
        instanceId: shader.id,
        name: "parameterOverrides-example-path",
        type: "string[]",
        value: ["u_innerGlow"],
      });
      rows.set("color-path", {
        id: "color-path",
        instanceId: shader.id,
        name: "parameterOverrides-color-path",
        type: "string[]",
        value: ["u_colorBack"],
      });
      rows.set("color-value", {
        id: "color-value",
        instanceId: shader.id,
        name: "parameterOverrides-color-value",
        type: "string",
        value: "#123456",
      });
      $props.set(rows);
    });
    await show("Gem Smoke");
    expect(panel.textContent).not.toContain("Group");
    const header = [...panel.querySelectorAll<HTMLElement>("*")].find(
      (element) =>
        element.childElementCount === 0 && element.textContent === "Parameters"
    )!;
    const lastInput = [...panel.querySelectorAll<HTMLInputElement>("input")].at(
      -1
    )!;
    let scrollArea: HTMLElement | null = lastInput;
    while (scrollArea && scrollArea.scrollHeight <= scrollArea.clientHeight) {
      scrollArea = scrollArea.parentElement;
    }
    expect(scrollArea).toBeTruthy();
    const headerTop = header.getBoundingClientRect().top;
    scrollArea!.scrollTop = 100;
    expect(scrollArea!.scrollTop).toBeGreaterThan(0);
    expect(header.getBoundingClientRect().top).toBe(headerTop);
    scrollArea!.scrollTop = 0;
    const colorLabel = [...panel.querySelectorAll<HTMLElement>("*")].find(
      (element) =>
        element.childElementCount === 0 && element.textContent === "Color back"
    )!;
    expect(colorLabel).toBeDefined();
    let colorRow = colorLabel.parentElement;
    while (colorRow && !colorRow.querySelector("input")) {
      colorRow = colorRow.parentElement;
    }
    const colorInput = colorRow?.querySelector("input");
    expect(colorInput).toBeTruthy();
    expect(colorRow?.querySelector('[aria-label="Remove"]')).toBeNull();
    expectSameRow(colorLabel, colorInput!);
    await act(async () => userEvent.click(colorLabel));
    expect(document.body.textContent).toContain(
      "Background color of the shader"
    );
    await act(async () =>
      page.getByRole("button", { name: "Reset value" }).first().click()
    );
    expect($props.get().has("color-value")).toBe(false);
    expect($props.get().get("color-path")?.value).toEqual(["u_colorBack"]);
    expect(colorInput!.value).toBe("rgb(240 239 234 / 1)");
    await show("Gem Smoke");
    const values = [
      ...panel.querySelectorAll<HTMLInputElement>('input[type="number"]'),
    ];
    expect(values.slice(0, 3).map((input) => input.valueAsNumber)).toEqual([
      80, 60, 55,
    ]);
    const scrubInput = values[3];
    vi.spyOn(scrubInput.parentElement!, "setPointerCapture").mockImplementation(
      () => {}
    );
    vi.spyOn(
      scrubInput.parentElement!,
      "requestPointerLock"
    ).mockImplementation(() => new Promise(() => {}));
    const scrub = (type: string, movementX = 0) =>
      act(() =>
        scrubInput.dispatchEvent(
          new PointerEvent(type, { bubbles: true, pressure: 0.5, movementX })
        )
      );
    let previewUpdates = 0;
    const stopListening = $memoryProps.listen(() => previewUpdates++);
    scrub("pointerdown");
    scrub("pointermove", 3);
    scrub("pointermove", 2);
    stopListening();
    expect(previewUpdates).toBe(1);
    expect(
      $memoryProps.get().get(key)?.get("parameterOverrides-example-value")
    ).toMatchObject({ type: "number", value: scrubInput.valueAsNumber / 100 });
    expect(
      [...$props.get().values()].some(
        (prop) => prop.name === "parameterOverrides-example-value"
      )
    ).toBe(false);
    scrub("pointercancel");
    expect(
      $memoryProps.get().get(key)?.has("parameterOverrides-example-value")
    ).toBeFalsy();
    const unsavedInput = values[0];
    vi.spyOn(
      unsavedInput.parentElement!,
      "setPointerCapture"
    ).mockImplementation(() => {});
    vi.spyOn(
      unsavedInput.parentElement!,
      "requestPointerLock"
    ).mockImplementation(() => new Promise(() => {}));
    const unsavedScrub = (type: string, movementX = 0) =>
      act(() =>
        unsavedInput.dispatchEvent(
          new PointerEvent(type, { bubbles: true, pressure: 0.5, movementX })
        )
      );
    unsavedScrub("pointerdown");
    unsavedScrub("pointermove", 3);
    unsavedScrub("pointermove", 2);
    const unsavedPreview = [...($memoryProps.get().get(key)?.values() ?? [])];
    const previewPath = unsavedPreview.find(
      (prop) =>
        prop.type === "string[]" && prop.value[0] === "u_innerDistortion"
    )!;
    expect(previewPath).toBeDefined();
    expect(
      $memoryProps
        .get()
        .get(key)
        ?.get(previewPath.name.slice(0, -4) + "value")
    ).toMatchObject({
      type: "number",
      value: unsavedInput.valueAsNumber / 100,
    });
    const projected = projectObjectProps({
      metas: componentMetas.get("Shader")!.props,
      values: $propValuesByInstanceSelectorWithMemoryProps.get().get(key)!,
      render: Object.fromEntries,
    });
    expect(projected.get("parameterOverrides")).toMatchObject({
      u_innerDistortion: unsavedInput.valueAsNumber / 100,
    });
    expect(
      [...$props.get().values()].some(
        (prop) =>
          prop.type === "string[]" && prop.value[0] === "u_innerDistortion"
      )
    ).toBe(false);
    unsavedScrub("pointercancel");
    expect($memoryProps.get().get(key)?.size ?? 0).toBe(0);
    unsavedScrub("pointerdown");
    unsavedScrub("pointermove", 3);
    unsavedScrub("pointermove", 2);
    const savedValue = unsavedInput.valueAsNumber / 100;
    unsavedScrub("pointerup");
    const savedPath = [...$props.get().values()].find(
      (prop) =>
        prop.type === "string[]" && prop.value[0] === "u_innerDistortion"
    )!;
    expect(savedPath).toBeDefined();
    expect(
      [...$props.get().values()].find(
        (prop) => prop.name === savedPath.name.slice(0, -4) + "value"
      )?.value
    ).toBe(savedValue);
    expect($memoryProps.get().get(key)?.size ?? 0).toBe(0);
    await act(async () => serverSyncStore.undo());
    expect($props.get().has(savedPath.id)).toBe(false);
    await show("Gem Smoke");
    const glowInput = panel.querySelectorAll<HTMLInputElement>(
      'input[type="number"]'
    )[3];
    glowInput.scrollIntoView();
    await act(async () => {
      await userEvent.fill(glowInput, "50");
      glowInput.blur();
    });
    expect(
      [...$props.get().values()].find(
        (prop) => prop.name === "parameterOverrides-example-value"
      )?.value
    ).toBe(0.5);
    await act(async () => serverSyncStore.undo());
    expect(
      [...$props.get().values()].find(
        (prop) => prop.name === "parameterOverrides-example-value"
      )
    ).toBeUndefined();
    scrollArea!.scrollTop = 0;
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
    expect(scrollArea!.scrollHeight).toBeGreaterThan(scrollArea!.clientHeight);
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
        new Map($props.get()).set("frame", {
          id: "frame",
          name: "frame",
          instanceId: shader.id,
          type: "expression",
          value: "500 * 2",
        })
      );
      $propValuesByInstanceSelector.set(
        new Map([
          [
            key,
            new Map<string, unknown>([
              ["shader", "File"],
              ["frame", 1000],
            ]),
          ],
        ])
      );
    });
    await expect.element(select).toHaveTextContent("File");
    expect(container.textContent).not.toContain("Group");
    expect(container.textContent).toContain("Source");
    expect(container.textContent).toContain("Parameters");
    expect(container.textContent).not.toContain("Fragment");
    const speedInput = container.querySelector<HTMLInputElement>(
      'input[type="number"]'
    )!;
    vi.spyOn(speedInput.parentElement!, "setPointerCapture").mockImplementation(
      () => {}
    );
    vi.spyOn(
      speedInput.parentElement!,
      "requestPointerLock"
    ).mockImplementation(() => new Promise(() => {}));
    for (const [type, movementX] of [
      ["pointerdown", 0],
      ["pointermove", 3],
      ["pointermove", 2],
    ] as const) {
      act(() =>
        speedInput.dispatchEvent(
          new PointerEvent(type, { bubbles: true, pressure: 0.5, movementX })
        )
      );
    }
    expect($memoryProps.get().get(key)?.has("frame")).toBeFalsy();
    expect($memoryProps.get().get(key)?.get("speed")?.value).toBe(
      speedInput.valueAsNumber
    );
    act(() =>
      speedInput.dispatchEvent(
        new PointerEvent("pointercancel", { bubbles: true })
      )
    );
    expect($props.get().get("frame")?.value).toBe("500 * 2");
    expect($memoryProps.get().get(key)?.has("speed")).toBeFalsy();
    const source: Prop = {
      id: "base",
      name: "parameters",
      instanceId: shader.id,
      type: "string",
      value: '{"amount":1,"vector":[1,2]}',
    };
    const previousOptions = $instancePropOptions.get().get(selector.join(","))!;
    const beforeFileScrub = $props.get();
    await act(async () => {
      setPropOptions(selector.join(","), {
        ...previousOptions,
        parameters: { options: ["amount"] },
      });
    });
    panel = await openParameters();
    const fileInput = input();
    vi.spyOn(fileInput.parentElement!, "setPointerCapture").mockImplementation(
      () => {}
    );
    vi.spyOn(fileInput.parentElement!, "requestPointerLock").mockImplementation(
      () => new Promise(() => {})
    );
    for (const [type, movementX] of [
      ["pointerdown", 0],
      ["pointermove", 3],
      ["pointermove", 2],
    ] as const) {
      act(() =>
        fileInput.dispatchEvent(
          new PointerEvent(type, { bubbles: true, pressure: 0.5, movementX })
        )
      );
    }
    expect($memoryProps.get().get(key)?.get("parameters")?.value).toBe(
      '{"amount":1}'
    );
    expect(stored()).toBeUndefined();
    await act(async () => {
      $props.set(
        new Map($props.get()).set("concurrent-parameters", {
          id: "concurrent-parameters",
          name: "parameters",
          instanceId: shader.id,
          type: "string",
          value: '{"other":2}',
        })
      );
      setPropOptions(selector.join(","), {
        ...previousOptions,
        parameters: { options: [] },
      });
    });
    const fileValue = fileInput.valueAsNumber;
    act(() =>
      fileInput.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }))
    );
    expect(stored()?.value).toBe('{"other":2,"amount":1}');
    expect(
      [...$props.get().values()].find(
        (prop) => prop.name === "parameterOverrides-example-value"
      )?.value
    ).toBe(fileValue);
    expect($memoryProps.get().get(key)?.has("parameters")).toBeFalsy();
    await act(async () => {
      serverSyncStore.undo();
      expect(
        [...$props.get().values()].find(
          (prop) => prop.name === "parameterOverrides-example-value"
        )
      ).toEqual(
        [...beforeFileScrub.values()].find(
          (prop) => prop.name === "parameterOverrides-example-value"
        )
      );
      expect(stored()?.value).toBe('{"other":2}');
      $props.set(beforeFileScrub);
      setPropOptions(selector.join(","), {
        ...previousOptions,
        parameters: { options: ["amount"] },
      });
    });
    expect(stored()).toBeUndefined();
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
    await show("Inline");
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
          value: '"Inline"',
        })
      );
    });
    await show("Inline");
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
    expect($props.get().get(saved.id)?.value).toBe('"Inline"');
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
    vi.restoreAllMocks();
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
}, 30_000);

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
          {field("fit", lottie.fit, "contain")}
          {field(
            "option",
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
    const [fit, select] =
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
      fit,
      select,
      number.parentElement!,
      url.parentElement!,
      asset,
      radio,
    ]) {
      expect(control.getBoundingClientRect().left).toBe(panel.left + 88);
    }
    for (const control of [fit, select, asset, toggle]) {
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

test("shows bindable Lottie playback controls without legacy group selectors", async () => {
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
    act(() =>
      setPropOptions("player,inner,section,outer", {
        inputs: {
          options: [],
          properties: {
            toggleEvent: {
              type: "boolean",
              control: "boolean",
              required: false,
            },
          },
        },
      })
    );
    const inputs = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "1 property"
    );
    expect(inputs).toBeDefined();
    await act(async () => userEvent.click(inputs!));
    await expect
      .poll(() => document.querySelector('[role="dialog"]'))
      .toBeTruthy();
    const inputPanel = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(inputPanel.textContent).toContain("toggleEvent");
    expect(inputPanel.querySelector('[role="switch"]')).toBeTruthy();
    expect(inputPanel.querySelector('[aria-label="Add property"]')).toBeNull();
    expect(inputPanel.querySelector('[aria-label="Remove"]')).toBeNull();
    await act(async () =>
      userEvent.click(inputPanel.querySelector<HTMLElement>('[role="switch"]')!)
    );
    expect(
      [...$props.get().values()].some(
        (prop) =>
          prop.instanceId === "player" &&
          prop.name.startsWith("inputs-") &&
          prop.name.endsWith("-value") &&
          prop.value === true
      )
    ).toBe(true);
    const eventLabel = [...inputPanel.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "toggleEvent"
    )!;
    act(() =>
      eventLabel.dispatchEvent(
        new MouseEvent("click", { bubbles: true, altKey: true })
      )
    );
    expect(
      [...$props.get().values()].some(
        (prop) =>
          prop.instanceId === "player" &&
          prop.name.startsWith("inputs-") &&
          prop.name.endsWith("-value")
      )
    ).toBe(false);
    expect(inputPanel.textContent).toContain("toggleEvent");
    await act(async () => userEvent.keyboard("{Escape}"));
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
    for (const name of ["Progress", "Paused"]) {
      const label = findLabel(name);
      expect(label).toBeDefined();
      expect(
        alt!.compareDocumentPosition(label!) & Node.DOCUMENT_POSITION_FOLLOWING
      ).not.toBe(0);
    }
    for (const name of ["Group", "Animation", "Timeline"]) {
      expect(findLabel(name)).toBeUndefined();
    }
    const paused = () =>
      [...$props.get().values()].find(
        (prop) => prop.instanceId === "player" && prop.name === "isPaused"
      )?.value;
    expect(paused()).toBeUndefined();
    const toggle = [
      ...container.querySelectorAll<HTMLElement>('[role="switch"]'),
    ].find(
      (item) =>
        findLabel("Paused")!.compareDocumentPosition(item) &
        Node.DOCUMENT_POSITION_FOLLOWING
    );
    await act(async () => userEvent.click(toggle!));
    expect(paused()).toBe(true);
    await act(async () => serverSyncStore.undo());
    expect(paused()).toBeUndefined();
    await expect
      .poll(() =>
        Array.from(
          container.querySelectorAll("textarea"),
          (input) => input.value
        )
      )
      .toContain("A spinning star");
  } finally {
    setPropOptions("player,inner,section,outer", undefined);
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

test("adds, edits and removes Rive properties independently", async () => {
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
      (button) => button.textContent?.trim() === "6 properties"
    );
    expect(openProperties).toBeDefined();
    await act(async () => userEvent.click(openProperties!));
    await expect
      .poll(() => document.querySelector('[role="dialog"]'))
      .toBeTruthy();
    const panel = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expectPickerOver(container, panel);
    expect(panel.querySelector('[aria-label="Add property"]')).toBeNull();
    expect(panel.querySelector('[aria-label="Remove"]')).toBeNull();
    const nested = [...panel.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "1 property"
    )!;
    const appleLabel = panel.querySelector<HTMLElement>('[title="apple"]')!;
    expectSameRow(appleLabel, nested);
    const longLabel = panel.querySelector<HTMLElement>(
      `[title="${longName}"]`
    )!;
    const longCount = longLabel.parentElement!.querySelector("button")!;
    expectSameRow(longLabel, longCount);
    expect(getComputedStyle(longLabel).textOverflow).toBe("ellipsis");
    const objectBinding =
      nested.parentElement!.querySelector<HTMLButtonElement>(
        'button[data-variant="default"]'
      )!;
    expect(objectBinding).toBeTruthy();
    await act(async () => userEvent.click(objectBinding));
    await expect
      .poll(() => document.querySelector('[aria-label="Expression editor"]'))
      .toBeTruthy();
    const expression = document.querySelector<HTMLElement>(
      '[aria-label="Expression editor"]'
    )!;
    await act(async () => userEvent.fill(expression, '{"stockChange": 5}'));
    await act(async () => userEvent.keyboard("{Tab}"));
    await act(async () => userEvent.keyboard("{Escape}"));
    await expect
      .poll(() =>
        [...$props.get().values()].some(
          (prop) =>
            prop.instanceId === "rive" &&
            prop.name.startsWith("modelProperties-") &&
            prop.type === "expression"
        )
      )
      .toBe(true);
    expect(
      [...$props.get().values()].some((prop) => prop.name === "modelProperties")
    ).toBe(false);
    expect(
      [...$props.get().values()].some(
        (prop) =>
          prop.instanceId === "rive" &&
          prop.name.startsWith("modelProperties-") &&
          prop.name.endsWith("-path") &&
          Array.isArray(prop.value) &&
          prop.value.join("/") === "apple"
      )
    ).toBe(true);
    await act(async () => serverSyncStore.undo());
    await act(async () => userEvent.click(nested));
    await expect
      .poll(() => document.querySelectorAll('[role="dialog"]').length)
      .toBe(2);
    const child = document.querySelectorAll<HTMLElement>('[role="dialog"]')[1];
    expectPickerOver(panel, child);
    expect(child.textContent).toContain("stockChange");
    expect(child.querySelector('[aria-label="Add property"]')).toBeNull();
    const stock = child.querySelector<HTMLInputElement>("input")!;
    await act(async () => userEvent.fill(stock, "12"));
    await act(async () => userEvent.keyboard("{Tab}"));
    await act(async () => userEvent.keyboard("{Escape}"));
    await expect
      .poll(() => document.querySelectorAll('[role="dialog"]').length)
      .toBe(1);
    const rows = () =>
      [...$props.get().values()].filter((prop) => prop.instanceId === "rive");
    expect(
      rows().some(
        (prop) =>
          Array.isArray(prop.value) &&
          prop.value.join("/") === "apple/stockChange"
      )
    ).toBe(true);
    expect(rows().some((prop) => prop.value === 12)).toBe(true);
    const enabled = panel.querySelector<HTMLElement>('[role="switch"]')!;
    await act(async () => userEvent.click(enabled));
    expect(
      rows().some(
        (prop) => Array.isArray(prop.value) && prop.value[0] === "enabled"
      )
    ).toBe(true);
    const colors = panel.querySelectorAll("color-input");
    expect(colors).toHaveLength(1);
    const instanceKey = getInstanceKey(selector);
    const change = (value: string) =>
      act(() =>
        colors[0].dispatchEvent(
          new CustomEvent("change", { detail: { value, colorspace: "hex" } })
        )
      );
    act(() => colors[0].dispatchEvent(new Event("open")));
    change("#0070ff");
    act(() => {
      document.dispatchEvent(new Event("pointerup"));
      colors[0].dispatchEvent(new Event("close"));
    });
    const colorName = rows().find(
      (prop) => Array.isArray(prop.value) && prop.value[0] === "rootColor"
    )!.name;
    const endName =
      getPropRowField(colorName, "modelProperties")!.prefix + "value";
    const saved = () => rows().find((prop) => prop.name === endName)?.value;
    const preview = () =>
      $memoryProps.get().get(instanceKey)?.get(endName)?.value;
    expect(saved()).toBe("#0070ff");
    act(() => colors[0].dispatchEvent(new Event("open")));
    change("#23567a");
    expect(preview()).toBe("#23567a");
    change("#0070ff");
    expect(preview()).toBeUndefined();
    change("#23567a");
    // Options are cleared while a new file is loading, then replaced by the selected artboard.
    act(() => setPropOptions(selector.join(","), undefined));
    expect(panel.isConnected).toBe(true);
    expect(panel.querySelector('[role="alert"]')).toBeNull();
    expect(panel.querySelector('[aria-label="Remove"]')).toBeTruthy();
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
        number: { options: ["apple/stockChange"] },
      })
    );
    expect(panel.querySelector('[role="alert"]')).toBeNull();
    expect(panel.querySelectorAll("color-input")).toHaveLength(1);
    expect(preview()).toBeUndefined();
    expect(saved()).toBe("#0070ff");

    // Legacy state-machine inputs can share names with model properties.
    await act(async () =>
      userEvent.click(
        panel.querySelector<HTMLButtonElement>('[aria-label="Close"]')!
      )
    );
    await expect
      .poll(() => document.querySelector('[role="dialog"]'))
      .toBeNull();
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
    const inputCount = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "2 properties"
    )!;
    expect(inputCount).toBeTruthy();
    await act(async () => userEvent.click(inputCount));
    await expect
      .poll(() => document.querySelector('[role="dialog"]'))
      .toBeTruthy();
    const inputPanel = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(inputPanel.querySelector('[aria-label="Add property"]')).toBeNull();
    expect(inputPanel.querySelectorAll('[role="switch"]')).toHaveLength(2);
    await act(async () =>
      userEvent.click(
        inputPanel.querySelectorAll<HTMLElement>('[role="switch"]')[0]
      )
    );
    expect(
      rows().some(
        (prop) =>
          prop.name.startsWith("stateMachineInputs-") &&
          Array.isArray(prop.value) &&
          prop.value[0] === "enabled"
      )
    ).toBe(true);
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
    const renderer = [
      ...container.querySelectorAll<HTMLElement>('[role="combobox"]'),
    ].find((item) => item.textContent?.trim() === "Canvas")!;
    await act(async () => userEvent.click(renderer));
    const webgl = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find((item) => item.textContent?.trim() === "WebGL2")!;
    await act(async () => userEvent.click(webgl));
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
  const pages = $pages.get();
  const metas = $registeredComponentMetas.get();
  const permit = $authPermit.get();
  const player: Instance = {
    id: "lottie",
    type: "instance",
    component: "Lottie",
    children: [],
  };
  try {
    $pages.set(
      createDefaultPages({ rootInstanceId: player.id, homePageId: "home" })
    );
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
        [
          "input-value",
          {
            id: "input-value",
            instanceId: player.id,
            name: "inputs-example-value",
            type: "boolean",
            value: true,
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
    expect(panel.querySelector('[aria-label="Remove"]')).toBeTruthy();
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
    const enabled = [...panel.querySelectorAll("button")].find(
      (button) => button.textContent === "enabled"
    );
    expect(enabled).toBeDefined();
    expectSameRow(enabled!, panel.querySelector('[role="switch"]')!);
    await act(async () => userEvent.keyboard("{Escape}"));
    act(() =>
      setPropOptions(player.id, {
        stateMachine: { options: ["None"], value: "None" },
        inputs: { options: [], hidden: true },
      })
    );
    expect(container.textContent).not.toContain("Inputs");
    expect($props.get().get("input-path")?.value).toEqual(["enabled"]);
    expect($props.get().get("input-value")?.value).toBe(true);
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
    expect(container.textContent).toContain("Inputs");
    const restored = [...container.querySelectorAll("button")].find(
      (item) => item.textContent?.trim() === "1 property"
    )!;
    await act(async () => userEvent.click(restored));
    await expect
      .poll(() => document.querySelector('[role="dialog"] [role="switch"]'))
      .toBeTruthy();
    expect(
      document
        .querySelector('[role="dialog"] [role="switch"]')
        ?.getAttribute("aria-checked")
    ).toBe("true");
    // Auto reports its progress while loading, then clears options on error.
    act(() =>
      setPropOptions(player.id, {
        player: { options: [], description: "Checking animation…" },
      })
    );
    expect(
      document.querySelector('[role="dialog"] [aria-label="Remove"]')
    ).toBeTruthy();
    act(() => setPropOptions(player.id, undefined));
    await act(async () =>
      page.getByRole("button", { name: "Remove", exact: true }).click()
    );
    expect($props.get().has("input-path")).toBe(false);
    expect($props.get().has("input-value")).toBe(false);
  } finally {
    act(() => root.unmount());
    container.remove();
    setPropOptions(player.id, undefined);
    selectInstance(undefined);
    $registeredComponentMetas.set(metas);
    $authPermit.set(permit);
    $props.set(props);
    $instances.set(instances);
    $pages.set(pages);
  }
});

test("recognizes a saved Rive property when the model exposes its path", async () => {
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
    setModelOptions(player.id, { number: { options: ["stock/price"] } });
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
