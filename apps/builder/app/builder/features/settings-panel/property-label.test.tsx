import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TooltipProvider } from "@webstudio-is/design-system";
import {
  blockComponent,
  contentBlockSourceProp,
  coreMetas,
  type Instance,
  type Prop,
} from "@webstudio-is/sdk";
import {
  $authPermit,
  $registeredComponentMetas,
  selectInstance,
  setPropOptions,
} from "~/shared/nano-states";
import { $instances, $props } from "~/shared/sync/data-stores";
import { PropertyLabel } from "./property-label";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const block: Instance = {
  type: "instance",
  id: "block",
  component: blockComponent,
  children: [],
};
const source: Prop = {
  id: "source",
  instanceId: block.id,
  name: contentBlockSourceProp,
  type: "asset",
  value: "asset",
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  $instances.set(new Map([[block.id, block]]));
  $props.set(new Map([[source.id, source]]));
  $registeredComponentMetas.set(new Map(Object.entries(coreMetas)));
  $authPermit.set("build");
  selectInstance([block.id]);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  selectInstance(undefined);
  setPropOptions(block.id, undefined);
  $instances.set(new Map());
  $props.set(new Map());
  $registeredComponentMetas.set(new Map());
  $authPermit.set("view");
  vi.unstubAllGlobals();
});

test("shows and updates the selected instance's runtime property description", () => {
  act(() => {
    setPropOptions(block.id, {
      [contentBlockSourceProp]: {
        options: [],
        description: "Checking animation…",
      },
    });
    root.render(
      <TooltipProvider>
        <PropertyLabel name={contentBlockSourceProp} />
      </TooltipProvider>
    );
  });
  const label = Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Source"
  );
  if (!label) {
    throw new Error("Expected Source property label");
  }
  act(() => label.click());
  expect(document.body.textContent).toContain("Checking animation…");
  act(() =>
    setPropOptions(block.id, {
      [contentBlockSourceProp]: {
        options: [],
        description: "Selected: Lightweight.",
      },
    })
  );
  expect(document.body.textContent).toContain("Selected: Lightweight.");
  act(() => setPropOptions(block.id, undefined));
  expect(document.body.textContent).not.toContain("Selected: Lightweight.");
});

test("uses the deletion override for tooltip reset and Alt-click", () => {
  const onDelete = vi.fn();
  act(() => {
    root.render(
      <TooltipProvider>
        <PropertyLabel name={contentBlockSourceProp} onDelete={onDelete} />
      </TooltipProvider>
    );
  });

  const label = Array.from(
    container.querySelectorAll<HTMLButtonElement>("button")
  ).find((element) => element.textContent === "Source");
  if (label === undefined) {
    throw new Error("Expected Source property label");
  }

  act(() => label.click());
  const reset = Array.from(
    document.body.querySelectorAll<HTMLButtonElement>("button")
  ).find((button) => button.textContent?.includes("Reset value"));
  if (reset === undefined) {
    throw new Error("Expected Reset value action");
  }
  act(() => reset.click());
  expect(onDelete).toHaveBeenCalledOnce();

  act(() =>
    label.dispatchEvent(
      new MouseEvent("click", { altKey: true, bubbles: true })
    )
  );
  expect(onDelete).toHaveBeenCalledTimes(2);
});

test("uses the owning property's reset behavior for a saved object field", () => {
  const marker: Prop = {
    id: "marker",
    instanceId: block.id,
    name: "settings-a-path",
    type: "string[]",
    value: ["color"],
  };
  const onDelete = vi.fn();
  act(() => {
    $props.set(new Map([[marker.id, marker]]));
    root.render(
      <TooltipProvider>
        <PropertyLabel
          name={marker.name}
          metaName={contentBlockSourceProp}
          onDelete={onDelete}
        />
      </TooltipProvider>
    );
  });
  const label = container.querySelector("button")!;
  act(() => label.click());
  const reset = [...document.body.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Reset value")
  );
  expect(reset).toBeDefined();
  act(() => reset!.click());
  expect(onDelete).toHaveBeenCalledOnce();
});

test("keeps delete wording for an optional property", () => {
  const marker: Prop = {
    id: "marker",
    instanceId: block.id,
    name: "optionalSetting",
    type: "string",
    value: "value",
  };
  act(() => {
    $props.set(new Map([[marker.id, marker]]));
    root.render(
      <TooltipProvider>
        <PropertyLabel name={marker.name} />
      </TooltipProvider>
    );
  });
  act(() => container.querySelector("button")!.click());
  expect(document.body.textContent).toContain("Delete property");
});
