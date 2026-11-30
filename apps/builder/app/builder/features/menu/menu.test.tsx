import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createDefaultPages } from "@webstudio-is/project-build";
import { TooltipProvider, toast } from "@webstudio-is/design-system";
import { ROOT_INSTANCE_ID, type Instance } from "@webstudio-is/sdk";
import type { Project } from "@webstudio-is/project";
import {
  $builderMode,
  $selectedPageId,
  selectInstance,
  selectInstances,
  selectPage,
} from "~/shared/nano-states";
import { $instances, $pages, $project } from "~/shared/sync/data-stores";
import { Menu } from "./menu";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

const setupProject = () => {
  const pages = createDefaultPages({
    homePageId: "home-page",
    rootInstanceId: "body",
  });
  const instances = new Map<Instance["id"], Instance>([
    [
      "body",
      {
        type: "instance",
        id: "body",
        component: "Body",
        children: [
          { type: "id", value: "box" },
          { type: "id", value: "heading" },
        ],
      },
    ],
    [
      "box",
      {
        type: "instance",
        id: "box",
        component: "Box",
        children: [],
      },
    ],
    [
      "heading",
      {
        type: "instance",
        id: "heading",
        component: "Heading",
        children: [],
      },
    ],
  ]);
  $pages.set(pages);
  $instances.set(instances);
  $project.set({ id: "090e6e14-ae50-4b2e-bd22-71733cec05bb" } as Project);
  selectPage("home-page");
};

const renderMenu = () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <TooltipProvider>
        <Menu defaultOpen />
      </TooltipProvider>
    );
  });
};

const findCopyLinkMenuItem = () =>
  Array.from(document.querySelectorAll('[role="menuitem"]')).find((element) =>
    element.textContent?.includes("Copy link to instance")
  ) as HTMLElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.unstubAllGlobals();
  $builderMode.set("design");
  $selectedPageId.set(undefined);
  $pages.set(undefined);
  $instances.set(new Map());
  $project.set(undefined);
  selectInstance(undefined);
});

describe("Menu Copy link to instance", () => {
  test("copies Builder URL preserving page and instance selector when selected", async () => {
    setupProject();
    selectInstance(["box", "body"]);
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const toastSuccess = vi
      .spyOn(toast, "success")
      .mockImplementation(() => "");

    try {
      renderMenu();
      const item = findCopyLinkMenuItem();
      expect(item).toBeDefined();
      expect(item?.getAttribute("aria-disabled")).not.toBe("true");

      act(() => {
        item?.click();
      });

      await vi.waitFor(() => {
        expect(writeText).toHaveBeenCalledTimes(1);
      });
      const copiedUrl = new URL(writeText.mock.calls[0][0]);
      expect(copiedUrl.searchParams.get("pageId")).toBe("home-page");
      expect(copiedUrl.searchParams.get("instance")).toBe("box,body");
      expect(toastSuccess).toHaveBeenCalledWith("Link copied");
    } finally {
      toastSuccess.mockRestore();
    }
  });

  test("is disabled when no instance, global root, or multiple instances are selected", () => {
    setupProject();

    selectInstance(undefined);
    renderMenu();
    expect(findCopyLinkMenuItem()?.getAttribute("aria-disabled")).toBe("true");

    act(() => {
      selectInstance([ROOT_INSTANCE_ID]);
    });
    expect(findCopyLinkMenuItem()?.getAttribute("aria-disabled")).toBe("true");

    act(() => {
      selectInstances([
        ["box", "body"],
        ["heading", "body"],
      ]);
    });
    expect(findCopyLinkMenuItem()?.getAttribute("aria-disabled")).toBe("true");
  });
});
