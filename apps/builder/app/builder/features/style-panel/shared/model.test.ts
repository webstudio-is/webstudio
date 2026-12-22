// Verifies style-panel model helpers including tag lookup and Global Root keyframe jump selection.
import { afterEach, expect, test } from "vitest";
import { createDefaultPages } from "@webstudio-is/project-build";
import {
  getStyleDeclKey,
  ROOT_INSTANCE_ID,
  type StyleDecl,
  type WsComponentMeta,
} from "@webstudio-is/sdk";
import {
  $registeredComponentMetas,
  $selectedBreakpointId,
  $selectedInstance,
  $selectedPageId,
  $selectedStyleSources,
  $selectedStyleState,
  selectInstance,
} from "~/shared/nano-states";
import {
  $breakpoints,
  $instances,
  $pages,
  $props,
  $styles,
  $styleSources,
  $styleSourceSelections,
  resetDataStores,
} from "~/shared/sync/data-stores";
import {
  $instanceTags,
  $keyframesFocusRequest,
  jumpToGlobalRootKeyframes,
} from "./model";

afterEach(() => {
  resetDataStores();
  $selectedPageId.set(undefined);
  $registeredComponentMetas.set(new Map());
  $selectedBreakpointId.set(undefined);
  $selectedStyleSources.set(new Map());
  $selectedStyleState.set(undefined);
  $keyframesFocusRequest.set(undefined);
  selectInstance(undefined);
});

test("resolves prop-selected component tags for the style panel", () => {
  const pages = createDefaultPages({ rootInstanceId: "list" });
  $pages.set(pages);
  $selectedPageId.set(pages.homePageId);
  $instances.set(
    new Map([
      [
        "list",
        {
          type: "instance" as const,
          id: "list",
          component: "List",
          children: [],
        },
      ],
    ])
  );
  $props.set(
    new Map([
      [
        "ordered",
        {
          id: "ordered",
          instanceId: "list",
          name: "ordered",
          type: "boolean" as const,
          value: true,
        },
      ],
    ])
  );
  $registeredComponentMetas.set(
    new Map<string, WsComponentMeta>([
      [
        "List",
        {
          props: {
            ordered: {
              type: "boolean",
              control: "boolean",
              required: false,
            },
          },
          renderedTag: {
            prop: "ordered",
            values: { true: "ol", false: "ul" },
            default: "ul",
          },
        },
      ],
    ])
  );
  selectInstance(["list"]);

  expect($instanceTags.get().get("list")).toBe("ol");
});

test("jumpToGlobalRootKeyframes selects the cascade-winning root local style source for the target breakpoint", () => {
  const pages = createDefaultPages({ rootInstanceId: "body" });
  $pages.set(pages);
  $selectedPageId.set(pages.homePageId);
  $instances.set(
    new Map([
      [
        "body",
        {
          type: "instance" as const,
          id: "body",
          component: "Body",
          children: [{ type: "id" as const, value: "box" }],
        },
      ],
      [
        "box",
        {
          type: "instance" as const,
          id: "box",
          component: "Box",
          children: [],
        },
      ],
    ])
  );
  $breakpoints.set(
    new Map([
      ["base", { id: "base", label: "Base" }],
      ["mobile", { id: "mobile", label: "Mobile", maxWidth: 767 }],
      ["desktop", { id: "desktop", label: "Desktop", minWidth: 1280 }],
    ])
  );
  $styleSources.set(
    new Map([
      ["root-local-1", { type: "local", id: "root-local-1" }],
      ["root-local-2", { type: "local", id: "root-local-2" }],
    ])
  );
  $styleSourceSelections.set(
    new Map([
      [
        ROOT_INSTANCE_ID,
        {
          instanceId: ROOT_INSTANCE_ID,
          values: ["root-local-1", "root-local-2"],
        },
      ],
    ])
  );

  const makeKeyframeDecl = (
    styleSourceId: string,
    breakpointId: string,
    fromOpacity: number
  ): StyleDecl => ({
    styleSourceId,
    breakpointId,
    property: "@keyframes fadeIn",
    value: {
      type: "keyframes",
      value: [
        {
          offset: 0,
          styles: {
            opacity: { type: "unit", unit: "number", value: fromOpacity },
          },
        },
        {
          offset: 1,
          styles: { opacity: { type: "unit", unit: "number", value: 1 } },
        },
      ],
    },
  });

  // Exact breakpoint match: root-local-1 is inserted first in $styles, but
  // root-local-2 appears later in Global Root's local style source order and wins.
  const exactDecls = [
    makeKeyframeDecl("root-local-1", "mobile", 0.1),
    makeKeyframeDecl("root-local-2", "mobile", 0.5),
  ];
  $styles.set(new Map(exactDecls.map((decl) => [getStyleDeclKey(decl), decl])));
  $selectedBreakpointId.set("mobile");
  selectInstance(["box", "body"]);

  jumpToGlobalRootKeyframes("fadeIn");
  expect($selectedInstance.get()?.id).toBe(ROOT_INSTANCE_ID);
  expect($selectedBreakpointId.get()).toBe("mobile");
  expect($selectedStyleSources.get().get(ROOT_INSTANCE_ID)).toBe(
    "root-local-2"
  );

  // Reversing Global Root local source order makes root-local-1 the winner.
  $styleSourceSelections.set(
    new Map([
      [
        ROOT_INSTANCE_ID,
        {
          instanceId: ROOT_INSTANCE_ID,
          values: ["root-local-2", "root-local-1"],
        },
      ],
    ])
  );
  $selectedBreakpointId.set("mobile");
  selectInstance(["box", "body"]);

  jumpToGlobalRootKeyframes("fadeIn");
  expect($selectedBreakpointId.get()).toBe("mobile");
  expect($selectedStyleSources.get().get(ROOT_INSTANCE_ID)).toBe(
    "root-local-1"
  );

  // Cascaded breakpoint match: jumping from mobile falls back to base and picks
  // the later root local source in selection order.
  $styleSourceSelections.set(
    new Map([
      [
        ROOT_INSTANCE_ID,
        {
          instanceId: ROOT_INSTANCE_ID,
          values: ["root-local-1", "root-local-2"],
        },
      ],
    ])
  );
  const baseDecls = [
    makeKeyframeDecl("root-local-1", "base", 0),
    makeKeyframeDecl("root-local-2", "base", 0.3),
  ];
  $styles.set(new Map(baseDecls.map((decl) => [getStyleDeclKey(decl), decl])));
  $selectedBreakpointId.set("mobile");
  selectInstance(["box", "body"]);

  jumpToGlobalRootKeyframes("fadeIn");
  expect($selectedBreakpointId.get()).toBe("base");
  expect($selectedStyleSources.get().get(ROOT_INSTANCE_ID)).toBe(
    "root-local-2"
  );

  // Exact breakpoint still beats base even if defined on an earlier root local source.
  const mixedBreakpointDecls = [
    makeKeyframeDecl("root-local-1", "mobile", 0.2),
    makeKeyframeDecl("root-local-2", "base", 0),
  ];
  $styles.set(
    new Map(mixedBreakpointDecls.map((decl) => [getStyleDeclKey(decl), decl]))
  );
  $selectedBreakpointId.set("mobile");
  selectInstance(["box", "body"]);

  jumpToGlobalRootKeyframes("fadeIn");
  expect($selectedBreakpointId.get()).toBe("mobile");
  expect($selectedStyleSources.get().get(ROOT_INSTANCE_ID)).toBe(
    "root-local-1"
  );

  // Non-applicable fallback: jumping from desktop when fadeIn only exists on mobile
  // still selects the cascade-winning root local source on mobile.
  $styles.set(new Map(exactDecls.map((decl) => [getStyleDeclKey(decl), decl])));
  $selectedBreakpointId.set("desktop");
  selectInstance(["box", "body"]);

  jumpToGlobalRootKeyframes("fadeIn");
  expect($selectedBreakpointId.get()).toBe("mobile");
  expect($selectedStyleSources.get().get(ROOT_INSTANCE_ID)).toBe(
    "root-local-2"
  );
});
