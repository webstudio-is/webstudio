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
  type PropMeta,
} from "@webstudio-is/sdk";
import {
  $authPermit,
  $registeredComponentMetas,
  selectInstance,
  setPropOptions,
} from "~/shared/nano-states";
import { $instances, $props } from "~/shared/sync/data-stores";
import { PropertyLabel, PropertyLabelContext } from "./property-label";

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
  ).find((button) => button.textContent?.includes("Delete property"));
  if (reset === undefined) {
    throw new Error("Expected Delete property action");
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

test("uses the owning property's deletion behavior for a saved object field", () => {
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
    button.textContent?.includes("Delete property")
  );
  expect(reset).toBeDefined();
  act(() => reset!.click());
  expect(onDelete).toHaveBeenCalledOnce();
});

test.each([
  { type: "number", control: "number", defaultValue: 0 },
  { type: "boolean", control: "boolean", defaultValue: false },
  { type: "string", control: "text", defaultValue: "" },
] as const)(
  "resets an optional property with default $defaultValue",
  (meta) => {
    const marker: Prop = {
      id: "marker",
      instanceId: block.id,
      name: "setting",
      type: "string",
      value: "changed",
    };
    act(() => {
      $registeredComponentMetas.set(
        new Map([
          [
            blockComponent,
            {
              ...coreMetas[blockComponent],
              props: {
                ...coreMetas[blockComponent].props,
                setting: { ...meta, required: false },
              },
            },
          ],
        ])
      );
      $props.set(new Map([[marker.id, marker]]));
      root.render(
        <TooltipProvider>
          <PropertyLabel name="setting" />
        </TooltipProvider>
      );
    });
    act(() => container.querySelector("button")!.click());
    expect(document.body.textContent).toContain("Reset value");
  }
);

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

test("resets a property with a runtime-provided value", () => {
  act(() => {
    $registeredComponentMetas.set(
      new Map([
        [
          blockComponent,
          {
            ...coreMetas[blockComponent],
            props: {
              ...coreMetas[blockComponent].props,
              [contentBlockSourceProp]: {
                type: "string",
                control: "select",
                options: [],
                required: false,
              },
            },
          },
        ],
      ])
    );
    setPropOptions(block.id, {
      [contentBlockSourceProp]: { options: [], value: "default" },
    });
    root.render(
      <TooltipProvider>
        <PropertyLabel name={contentBlockSourceProp} />
      </TooltipProvider>
    );
  });
  act(() => container.querySelector("button")!.click());
  expect(document.body.textContent).toContain("Reset value");
});

test.each([
  { defaultValue: 0, action: "Reset value" },
  { defaultValue: undefined, action: "Reset value" },
])(
  "uses discovered object defaults to choose $action",
  ({ defaultValue, action }) => {
    const marker: Prop = {
      id: "marker",
      instanceId: block.id,
      name: "settings-a-path",
      type: "string[]",
      value: ["amount"],
    };
    const onDelete = vi.fn();
    act(() => {
      $registeredComponentMetas.set(
        new Map([
          [
            blockComponent,
            {
              ...coreMetas[blockComponent],
              props: {
                ...coreMetas[blockComponent].props,
                settings: {
                  type: "object",
                  control: "object",
                  required: false,
                  properties: {},
                },
              },
            },
          ],
        ])
      );
      $props.set(new Map([[marker.id, marker]]));
      setPropOptions(block.id, {
        settings: {
          options: [],
          properties: {
            amount: {
              type: "number",
              control: "number",
              required: false,
              defaultValue,
            },
          },
        },
      });
      root.render(
        <TooltipProvider>
          <PropertyLabel
            name={marker.name}
            metaName="settings"
            onDelete={onDelete}
          />
        </TooltipProvider>
      );
    });
    act(() => container.querySelector("button")!.click());
    const actionButton = [...document.body.querySelectorAll("button")].find(
      (button) => button.textContent?.includes(action)
    );
    expect(actionButton).toBeDefined();
    act(() => actionButton!.click());
    expect(onDelete).toHaveBeenCalledOnce();
  }
);

test.each(["static", "discovered"] as const)(
  "recognizes nested %s object defaults",
  (source) => {
    const nested: PropMeta = {
      type: "object",
      control: "object",
      required: false,
      properties: {
        nested: {
          type: "object",
          control: "object",
          required: false,
          properties: {
            enabled: {
              type: "boolean",
              control: "boolean",
              required: false,
              defaultValue: false,
            },
          },
        },
      },
    };
    act(() => {
      $registeredComponentMetas.set(
        new Map([
          [
            blockComponent,
            {
              ...coreMetas[blockComponent],
              props: {
                ...coreMetas[blockComponent].props,
                settings: {
                  ...nested,
                  properties: source === "static" ? nested.properties : {},
                },
              },
            },
          ],
        ])
      );
      setPropOptions(block.id, {
        settings: {
          options: [],
          properties: source === "discovered" ? nested.properties : {},
        },
      });
      root.render(
        <TooltipProvider>
          <PropertyLabel name={contentBlockSourceProp} metaName="settings" />
        </TooltipProvider>
      );
    });
    act(() => container.querySelector("button")!.click());
    expect(document.body.textContent).toContain("Reset value");
  }
);

test.each([
  { hasDefault: true, action: "Reset value" },
  { hasDefault: false, action: "Delete property" },
])(
  "uses the nested value's fallback to choose $action",
  ({ hasDefault, action }) => {
    act(() => {
      root.render(
        <TooltipProvider>
          <PropertyLabelContext.Provider
            value={{ label: "Nested", hasDefault }}
          >
            <PropertyLabel name={contentBlockSourceProp} />
          </PropertyLabelContext.Provider>
        </TooltipProvider>
      );
    });
    act(() => container.querySelector("button")!.click());
    expect(document.body.textContent).toContain(action);
  }
);
