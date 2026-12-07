import { createRoot, type Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  TooltipProvider,
  TreeNode,
  TreeRoot,
} from "@webstudio-is/design-system";
import type { Project } from "@webstudio-is/project";
import { createDefaultPages } from "@webstudio-is/project-build";
import { coreMetas, elementComponent, type Instance } from "@webstudio-is/sdk";
import { subscribeCommands } from "~/builder/shared/commands";
import {
  $registeredComponentMetas,
  $selectedPageId,
  clearInstanceSelection,
  selectInstance,
} from "~/shared/nano-states";
import { expectSlotsShareFragment } from "~/shared/slot-test-utils";
import { $instances, $pages, $project } from "~/shared/sync/data-stores";
import { registerContainers, serverSyncStore } from "~/shared/sync/sync-stores";
import { NavigatorTree } from "./navigator-tree";

const instance = (
  id: string,
  component: string,
  label: string,
  ...children: string[]
): [string, Instance] => [
  id,
  {
    type: "instance",
    id,
    component,
    label,
    children: children.map((value) => ({ type: "id", value })),
  },
];

let container: HTMLDivElement;
let root: Root;
let unsubscribeCommands: () => void;

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

registerContainers();

beforeEach(() => {
  $registeredComponentMetas.set(new Map(Object.entries(coreMetas)));
  $pages.set(
    createDefaultPages({ rootInstanceId: "body", homePageId: "home" })
  );
  $selectedPageId.set("home");
  $project.set({ id: "slot-keyboard" } as Project);
  $instances.set(
    new Map([
      instance("body", elementComponent, "Body", "slot-a", "slot-b"),
      instance("slot-a", "Slot", "Slot A", "fragment"),
      instance("slot-b", "Slot", "Slot B", "fragment"),
      instance("fragment", "Fragment", "Shared fragment", "box", "heading"),
      instance("box", elementComponent, "Drop Div"),
      instance("heading", elementComponent, "Slot Heading"),
    ])
  );
  selectInstance(["box", "fragment", "slot-a", "body"]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <TooltipProvider>
        <NavigatorTree />
      </TooltipProvider>
    )
  );
  unsubscribeCommands = subscribeCommands();
});

afterEach(() => {
  unsubscribeCommands();
  act(() => root.unmount());
  container.remove();
  clearInstanceSelection();
  $selectedPageId.set(undefined);
  $pages.set(undefined);
  $instances.set(new Map());
  $project.set(undefined);
  $registeredComponentMetas.set(new Map());
  serverSyncStore.transactionManager.currentStack = [];
  serverSyncStore.transactionManager.undoneStack = [];
  serverSyncStore.popAll();
});

const selectedRows = () =>
  Array.from(
    container.querySelectorAll("[data-tree-button][aria-selected='true']"),
    (button) => button.textContent?.trim()
  );

const getRowButton = (rootElement: HTMLElement, label: string) => {
  const button = Array.from(
    rootElement.querySelectorAll<HTMLButtonElement>("[data-tree-button]")
  ).find((candidate) => candidate.textContent?.trim() === label);
  if (button === undefined) {
    throw new Error(`Expected tree row button "${label}"`);
  }
  return button;
};

const dispatchKeyDown = (target: HTMLElement, init: KeyboardEventInit) =>
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        ...init,
      })
    );
  });

test("Shift+ArrowDown selects exactly one additional row in the shared Slot", () => {
  const dropDivButton = getRowButton(container, "Drop Div");
  act(() => {
    dropDivButton.click();
    dropDivButton.focus();
  });
  expect(selectedRows()).toEqual(["Drop Div"]);

  dispatchKeyDown(dropDivButton, { key: "ArrowDown", shiftKey: true });

  expect(selectedRows()).toEqual(["Drop Div", "Slot Heading"]);
  expect(document.activeElement).toBe(getRowButton(container, "Slot Heading"));
});

test.each([
  {
    label: "Drop Div",
    key: "ArrowUp",
    remaining: "heading",
    order: ["box", "slot-a", "slot-b"],
  },
  {
    label: "Slot Heading",
    key: "ArrowDown",
    remaining: "box",
    order: ["slot-a", "heading", "slot-b"],
  },
])(
  "Ctrl+$key moves $label out of both Slot occurrences from Navigator focus",
  ({ label, key, remaining, order }) => {
    const rowButton = getRowButton(container, label);
    act(() => {
      rowButton.click();
      rowButton.focus();
    });
    dispatchKeyDown(rowButton, { key, ctrlKey: true });

    const instances = $instances.get();
    expectSlotsShareFragment(instances, ["slot-a", "slot-b"]);
    expect(instances.get("body")?.children).toEqual(
      order.map((value) => ({ type: "id", value }))
    );
    expect(instances.get("fragment")?.children).toEqual([
      { type: "id", value: remaining },
    ]);
  }
);

test("Cmd/Ctrl+Arrow move shortcuts do not move Builder items when unrelated element or another tree has focus", () => {
  const otherContainer = document.createElement("div");
  document.body.appendChild(otherContainer);
  const otherRoot = createRoot(otherContainer);
  try {
    act(() =>
      otherRoot.render(
        <TooltipProvider>
          <button type="button">Outside control</button>
          <TreeRoot>
            <TreeNode
              level={1}
              isSelected={false}
              buttonProps={{}}
              action={null}
            >
              Other Tree Row
            </TreeNode>
          </TreeRoot>
        </TooltipProvider>
      )
    );

    const beforeFragmentChildren = $instances.get().get("fragment")?.children;
    const beforeBodyChildren = $instances.get().get("body")?.children;

    // 1. Focus an unrelated button outside Navigator.
    const outsideButton =
      otherContainer.querySelector<HTMLButtonElement>("button")!;
    outsideButton.focus();
    dispatchKeyDown(outsideButton, { key: "ArrowUp", ctrlKey: true });
    dispatchKeyDown(outsideButton, { key: "ArrowDown", metaKey: true });
    expect($instances.get().get("fragment")?.children).toEqual(
      beforeFragmentChildren
    );
    expect($instances.get().get("body")?.children).toEqual(beforeBodyChildren);

    // 2. Focus a row in another TreeRoot (without onMove).
    const otherTreeRow =
      otherContainer.querySelector<HTMLButtonElement>("[data-tree-button]")!;
    otherTreeRow.focus();
    dispatchKeyDown(otherTreeRow, { key: "ArrowUp", ctrlKey: true });
    dispatchKeyDown(otherTreeRow, { key: "ArrowRight", metaKey: true });
    dispatchKeyDown(otherTreeRow, { key: "ArrowLeft", ctrlKey: true });
    expect($instances.get().get("fragment")?.children).toEqual(
      beforeFragmentChildren
    );
    expect($instances.get().get("body")?.children).toEqual(beforeBodyChildren);
  } finally {
    act(() => otherRoot.unmount());
    otherContainer.remove();
  }
});
