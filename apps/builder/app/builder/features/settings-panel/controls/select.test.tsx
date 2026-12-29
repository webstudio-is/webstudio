import { page, userEvent } from "@vitest/browser/context";
import { act } from "react-dom/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import {
  selectInstance,
  setPropOptions,
  $instancePropOptions,
} from "~/shared/nano-states";
import { createAssetManagerTestRenderer } from "~/builder/shared/asset-manager/test-utils";
import { createObjectPool } from "~/shared/sync/sync-stores";
import { SelectControl } from "./select";

const renderer = createAssetManagerTestRenderer();

afterEach(() => {
  renderer.cleanup();
  selectInstance(undefined);
  setPropOptions("item,parent", undefined);
});

test("shows choices for the selected instance and hides the select when the file changes", async () => {
  selectInstance(["item", "parent"]);
  const onChange = vi.fn();
  const container = renderer.render(
    <TooltipProvider>
      <SelectControl
        meta={{
          control: "select",
          type: "string",
          required: false,
          options: [],
        }}
        instanceId="item"
        propName="animationId"
        prop={undefined}
        computedValue="stale"
        onChange={onChange}
      />
    </TooltipProvider>
  );
  expect(container.querySelector('[role="combobox"]')).toBeNull();
  const pool = createObjectPool();
  const choices = { animationId: { value: "one", options: ["one", "two"] } };
  const publish = (selector: string) => {
    act(() => {
      pool.applyTransaction({
        id: "choices",
        object: "instancePropOptions",
        payload: new Map([[selector, choices]]),
      });
    });
  };
  publish("item,other");
  expect(container.querySelector('[role="combobox"]')).toBeNull();
  publish("item,parent");
  const select = page.getByRole("combobox");
  await expect.element(select).toHaveTextContent("one");
  await act(async () => {
    await select.click();
  });
  await act(async () => {
    await page.getByRole("option", { name: "two" }).click();
  });
  expect(onChange).toHaveBeenCalledWith({ type: "string", value: "two" });
  act(() => setPropOptions("item,parent", undefined));
  expect(container.querySelector('[role="combobox"]')).toBeNull();
});

test("publishes only the selected placement while many copies mount", () => {
  const choices = { animationId: { value: "one", options: ["one", "two"] } };
  selectInstance(["item", "parent"]);
  setPropOptions("item,parent", choices);
  const selected = $instancePropOptions.get();
  try {
    for (let i = 0; i < 100; i++) {
      setPropOptions("item," + i, {
        animationId: { ...choices.animationId, value: String(i) },
      });
    }
    expect($instancePropOptions.get()).toBe(selected);
    selectInstance(["item", "51"]);
    expect([...$instancePropOptions.get().keys()]).toEqual(["item,51"]);
    expect($instancePropOptions.get().get("item,51")?.animationId.value).toBe(
      "51"
    );
    selectInstance(["other"]);
    expect($instancePropOptions.get().size).toBe(0);
  } finally {
    for (let i = 0; i < 100; i++) {
      setPropOptions("item," + i, undefined);
    }
  }
});

test("previews highlighted choices and clears the preview on cancellation and selection", async () => {
  const onChange = vi.fn();
  const onPreview = vi.fn();
  renderer.render(
    <TooltipProvider>
      <SelectControl
        meta={{
          control: "select",
          type: "string",
          required: false,
          options: ["Custom", "Mesh Gradient", "Warp"],
        }}
        instanceId="item"
        propName="shader"
        prop={undefined}
        computedValue="Custom"
        onChange={onChange}
        onPreview={onPreview}
      />
    </TooltipProvider>
  );
  const select = page.getByRole("combobox", { name: "Shader" });
  await act(async () => select.click());
  await act(async () =>
    page.getByRole("option", { name: "Mesh Gradient" }).hover()
  );
  expect(onPreview).toHaveBeenLastCalledWith("Mesh Gradient");
  expect(onChange).not.toHaveBeenCalled();
  await act(async () => userEvent.keyboard("{Escape}"));
  expect(onPreview).toHaveBeenLastCalledWith(undefined);
  expect(onChange).not.toHaveBeenCalled();
  await act(async () => select.click());
  await act(async () => page.getByRole("option", { name: "Warp" }).click());
  expect(onChange).toHaveBeenCalledWith({ type: "string", value: "Warp" });
  expect(onPreview).toHaveBeenLastCalledWith(undefined);
});
