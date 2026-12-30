import { expect, test, vi } from "vitest";
import { createDefaultPages } from "@webstudio-is/project-build";
import { type Instance, encodeDataSourceVariable } from "@webstudio-is/sdk";
import { selectInstance, $selectedPageId } from "~/shared/nano-states";
import { $instances, $pages } from "~/shared/sync/data-stores";
import { registerContainers } from "~/shared/sync/sync-stores";
import { $selectedInstanceScope } from "./shared";

test("the picker gives a renamed group a safe alias for the same binding", async () => {
  registerContainers();
  const group: Instance = {
    id: "group",
    type: "instance",
    component: "@webstudio-is/sdk-components-animation:AnimateChildren",
    label: "System",
    children: [{ type: "id", value: "child" }],
  };
  $pages.set(
    createDefaultPages({ rootInstanceId: group.id, homePageId: "home" })
  );
  $selectedPageId.set("home");
  $instances.set(
    new Map([
      [group.id, group],
      [
        "child",
        { id: "child", type: "instance", component: "Box", children: [] },
      ],
    ])
  );
  selectInstance(["child", group.id]);
  const id = encodeDataSourceVariable("$animation$group");
  try {
    await vi.waitFor(() =>
      expect($selectedInstanceScope.get().aliases.get(id)).toBe("system_1")
    );
    $instances.set(
      new Map($instances.get()).set(group.id, { ...group, label: "Default" })
    );
    await vi.waitFor(() =>
      expect($selectedInstanceScope.get().aliases.get(id)).toBe("default_")
    );
  } finally {
    selectInstance(undefined);
    $instances.set(new Map());
    $pages.set(undefined);
  }
});
