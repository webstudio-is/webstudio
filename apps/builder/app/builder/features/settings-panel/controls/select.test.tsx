import { page } from "@vitest/browser/context";
import { act } from "react-dom/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import { selectInstance, setPropOptions } from "~/shared/nano-states";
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
